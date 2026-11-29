import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { randomUUID, randomInt, createHash } from "node:crypto";
import type { Designation, OtpPurpose } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import {
  ACCESS_COOKIE,
  clearAuthCookies,
  getRefreshTokenFromRequest,
  setAuthCookies,
  setCsrfCookie,
  tokenBody,
} from "../lib/cookies.js";
import { getCookie } from "hono/cookie";
import { signAccessToken } from "../lib/jwt.js";
import {
  issueTokenPair,
  revokeByRefreshToken,
  revokeSession,
  revokeUserSessions,
  rotateRefreshToken,
} from "../lib/session.js";
import { publicUserSelect, toPublicUser, isValidDesignation } from "../lib/user.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { authenticate } from "../lib/request-context.js";
import { googleAuthRoutes } from "./google.js";
import { mfaRoutes } from "./mfa.js";
import {
  sendOtpEmail,
  isEmailConfigured,
  notifyNewUserRegistered,
  sendExistingAccountEmail,
  sendPasswordChangedEmail,
} from "../lib/email.js";
import {
  assertNotLocked,
  clearLimit,
  getClientIp,
  rateLimit,
  recordFailure,
} from "../lib/rate-limit.js";
import { assertStrongPassword } from "../lib/password-policy.js";
import { isCaptchaConfigured, verifyCaptcha } from "../lib/captcha.js";
import { CodedError } from "../lib/errors.js";
import { recordSecurityEvent } from "../lib/security-events.js";

type RegisterBody = {
  email?: string;
  password?: string;
  name?: string;
  code?: string;
};

type LoginBody = {
  email?: string;
  password?: string;
  captchaToken?: string;
};

type RefreshBody = {
  refreshToken?: string;
};

const FIFTEEN_MINUTES = 15 * 60 * 1000;
/** Failures for one email from one address before it is locked out. */
const MAX_LOGIN_FAILURES_PER_ADDRESS = 10;
/** Higher, so one attacker cannot easily lock the real owner out. */
const MAX_LOGIN_FAILURES_PER_EMAIL = 50;
const CAPTCHA_AFTER_FAILURES = 3;
const MAX_OTP_FAILURES = 8;
const UPLOAD_TOKEN_LIFETIME = "10m";
const BAD_CREDENTIALS = "Invalid email or password. If you signed up with Google, use Continue with Google.";

/** Compared against when there is no password, so timing reveals nothing. */
const dummyHash = hashPassword(randomUUID());

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function parseEmail(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    throw new HTTPException(400, { message: "Email is required" });
  }
  const email = normalizeEmail(value);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HTTPException(400, { message: "Invalid email address" });
  }
  return email;
}

function parseOtpPurpose(value: unknown, fallback: OtpPurpose): OtpPurpose {
  if (value === undefined || value === null || value === "") return fallback;
  // Password reset codes are only issued and accepted by the reset routes.
  if (value !== "REGISTRATION" && value !== "LOGIN") {
    throw new HTTPException(400, { message: "Invalid OTP purpose" });
  }
  return value;
}

/** Look up an unexpired OTP, locking the address after repeated wrong guesses. */
async function findValidOtp(c: Context, email: string, code: string, purpose: OtpPurpose) {
  const key = `otp-fail:${email}`;
  await assertNotLocked(key, MAX_OTP_FAILURES, FIFTEEN_MINUTES, "Too many incorrect codes.");

  const codeHash = createHash("sha256").update(code).digest("hex");
  const storedOtp = await prisma.otpCode.findFirst({
    where: { email, purpose, codeHash, expiresAt: { gt: new Date() } },
  });

  if (!storedOtp) {
    if ((await recordFailure(key, FIFTEEN_MINUTES)) === MAX_OTP_FAILURES) {
      recordSecurityEvent(c, {
        type: "CODE_GUESSING",
        severity: "HIGH",
        message: "Too many wrong email codes were entered for an account.",
        email,
      });
    }
  } else {
    await clearLimit(key);
  }
  return storedOtp;
}

async function issueOtp(email: string, purpose: OtpPurpose) {
  const code = randomInt(100000, 1000000).toString();
  const codeHash = createHash("sha256").update(code).digest("hex");

  await prisma.otpCode.deleteMany({ where: { email, purpose } });
  await prisma.otpCode.create({
    data: {
      id: randomUUID(),
      email,
      codeHash,
      purpose,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  return code;
}

async function limitCodeRequests(c: Context, email: string) {
  await rateLimit(`otp-send-ip:${getClientIp(c)}`, 30, FIFTEEN_MINUTES, "Too many code requests.");
  await rateLimit(`otp-cooldown:${email}`, 1, 30 * 1000, "A code was just sent.");
  await rateLimit(`otp-send:${email}`, 5, FIFTEEN_MINUTES, "Too many code requests.");
}

/**
 * An account created by guest checkout has never proven ownership of its email,
 * so whoever later verifies that email by OTP may claim it.
 */
function isUnclaimedAccount(user: { passwordHash: string | null; googleId: string | null }) {
  return !user.passwordHash && !user.googleId;
}

async function signIn(c: Context, user: Parameters<typeof issueTokenPair>[0], status: 200 | 201 = 200) {
  const tokens = await issueTokenPair(user, c);
  setAuthCookies(c, tokens.accessToken, tokens.refreshToken);
  return c.json({ user: tokens.user, expiresIn: tokens.expiresIn, ...tokenBody(c, tokens) }, status);
}

export const authRoutes = new Hono<{ Variables: AuthVariables }>();

authRoutes.route("/google", googleAuthRoutes);
authRoutes.route("/mfa", mfaRoutes);

authRoutes.post("/register", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as RegisterBody;
  const email = parseEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  assertStrongPassword(password, email);
  const name = body.name?.trim().slice(0, 120) || null;
  const code = body.code?.trim();

  if (!code || !/^\d{6}$/.test(code)) {
    throw new HTTPException(400, { message: "A valid 6-digit OTP code is required for registration" });
  }

  await rateLimit(`register-ip:${getClientIp(c)}`, 30, FIFTEEN_MINUTES);

  // The code is checked first: only the owner of an address learns anything about it.
  const storedOtp = await findValidOtp(c, email, code, "REGISTRATION");
  if (!storedOtp) {
    throw new HTTPException(400, { message: "Invalid or expired OTP verification code" });
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && !isUnclaimedAccount(existing)) {
    throw new HTTPException(409, { message: "Email is already registered. Please login instead." });
  }

  await prisma.otpCode.deleteMany({
    where: { email, purpose: "REGISTRATION" },
  });

  const passwordHash = await hashPassword(password);
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash, name: name || existing.name },
      })
    : await prisma.user.create({
        data: { email, passwordHash, name },
      });
  if (existing) await revokeUserSessions(existing.id);

  notifyNewUserRegistered({
    userId: user.id,
    userName: user.name || user.email?.split("@")[0] || user.email || "",
    userEmail: user.email || "",
    signupMethod: "email",
  }).catch((err) => console.error("[auth] Failed to send welcome email:", err));

  return signIn(c, user, 201);
});

authRoutes.post("/login", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as LoginBody;
  const email = parseEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || password.length > 200) {
    throw new HTTPException(400, { message: "Email and password are required" });
  }

  const ip = getClientIp(c);
  const pairKey = `login-fail:${email}|${ip}`;
  const emailKey = `login-fail:${email}`;
  const pairFailures = await assertNotLocked(pairKey, MAX_LOGIN_FAILURES_PER_ADDRESS, FIFTEEN_MINUTES);
  await assertNotLocked(emailKey, MAX_LOGIN_FAILURES_PER_EMAIL, FIFTEEN_MINUTES);
  await rateLimit(`login-ip:${ip}`, 100, FIFTEEN_MINUTES);

  if (isCaptchaConfigured() && pairFailures >= CAPTCHA_AFTER_FAILURES) {
    if (!(await verifyCaptcha(body.captchaToken, ip))) {
      throw new CodedError(401, "CAPTCHA_REQUIRED", "Please complete the verification challenge.");
    }
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await verifyPassword(password, user?.passwordHash || (await dummyHash));
  if (!user || !user.passwordHash || !valid) {
    const [pair, total] = await Promise.all([
      recordFailure(pairKey, FIFTEEN_MINUTES),
      recordFailure(emailKey, FIFTEEN_MINUTES),
    ]);
    if (pair === MAX_LOGIN_FAILURES_PER_ADDRESS || total === MAX_LOGIN_FAILURES_PER_EMAIL) {
      recordSecurityEvent(c, {
        type: "LOGIN_LOCKOUT",
        severity: user?.role === "ADMIN" ? "HIGH" : "MEDIUM",
        message: "Sign-in was locked after repeated wrong passwords.",
        userId: user?.id,
        email,
      });
    }
    throw new HTTPException(401, { message: BAD_CREDENTIALS });
  }
  await clearLimit(pairKey);

  return signIn(c, user);
});

authRoutes.post("/refresh", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as RefreshBody;
  const refreshToken = getRefreshTokenFromRequest(c, body.refreshToken);

  if (!refreshToken) {
    throw new HTTPException(400, { message: "Refresh token is required" });
  }

  const tokens = await rotateRefreshToken(c, refreshToken);
  if (!tokens) {
    throw new HTTPException(401, { message: "Invalid or expired refresh token" });
  }
  setAuthCookies(c, tokens.accessToken, tokens.refreshToken);
  return c.json({ user: tokens.user, expiresIn: tokens.expiresIn, ...tokenBody(c, tokens) });
});

authRoutes.post("/logout", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as RefreshBody;
  const refreshToken = getRefreshTokenFromRequest(c, body.refreshToken);
  const auth = await authenticate(c);

  if (auth) await revokeSession(auth.sessionId);
  if (refreshToken) await revokeByRefreshToken(refreshToken);

  clearAuthCookies(c);
  return c.json({ success: true });
});

/** Gives a signed-in page the token it must echo back on changes. */
authRoutes.get("/csrf", async (c) => {
  setCsrfCookie(c);
  c.header("Cache-Control", "no-store");
  return c.json({ success: true });
});

/**
 * Large course files go straight to the API (the web host limits upload size),
 * where cookies are not sent. This short-lived token can only upload.
 */
authRoutes.post("/upload-token", requireAuth, requireAdmin, async (c) => {
  const auth = (await authenticate(c))!;
  const token = await signAccessToken(
    { sub: auth.userId, email: auth.email, sid: auth.sessionId, scope: "upload" },
    UPLOAD_TOKEN_LIFETIME
  );
  c.header("Cache-Control", "no-store");
  return c.json({ token });
});

authRoutes.get("/sessions", requireAuth, async (c) => {
  const auth = (await authenticate(c))!;
  const sessions = await prisma.session.findMany({
    where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: "desc" },
    select: { id: true, ip: true, userAgent: true, createdAt: true, lastUsedAt: true },
  });
  return c.json({
    sessions: sessions.map((session) => ({ ...session, current: session.id === auth.sessionId })),
  });
});

authRoutes.delete("/sessions/:id", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const session = await prisma.session.findFirst({ where: { id: c.req.param("id"), userId } });
  if (!session) throw new HTTPException(404, { message: "Session not found" });
  await revokeSession(session.id);
  return c.json({ success: true });
});

authRoutes.post("/sessions/revoke-all", requireAuth, async (c) => {
  const auth = (await authenticate(c))!;
  const body = (await c.req.json().catch(() => ({}))) as { keepCurrent?: boolean };
  const keepCurrent = body.keepCurrent !== false;
  await revokeUserSessions(auth.userId, keepCurrent ? auth.sessionId : undefined);
  if (!keepCurrent) clearAuthCookies(c);
  return c.json({ success: true });
});

authRoutes.get("/me", requireAuth, async (c) => {
  const authUser = c.get("user");
  const user = await prisma.user.findUnique({
    where: { id: authUser.sub },
    select: publicUserSelect,
  });

  if (!user) {
    throw new HTTPException(401, { message: "Unauthorized" });
  }

  // Pages signed in before CSRF protection existed pick up a token here.
  if (getCookie(c, ACCESS_COOKIE) && !getCookie(c, "csrf_token")) setCsrfCookie(c);

  return c.json({ user: toPublicUser(user) });
});

type UpdateProfileBody = {
  name?: string;
  designation?: string | null;
  avatarUrl?: string | null;
};

authRoutes.patch("/me", requireAuth, async (c) => {
  const authUser = c.get("user");
  const body = (await c.req.json().catch(() => ({}))) as UpdateProfileBody;

  const data: { name?: string | null; designation?: Designation | null; avatarUrl?: string | null } = {};

  if (body.name !== undefined) {
    data.name = body.name?.trim().slice(0, 120) || null;
  }

  if (body.avatarUrl !== undefined) {
    const avatarUrl = body.avatarUrl?.trim() || null;
    if (avatarUrl && !/^(https?:\/\/|\/(?!\/))/i.test(avatarUrl)) {
      throw new HTTPException(400, { message: "Avatar must be a web address" });
    }
    data.avatarUrl = avatarUrl;
  }

  if (body.designation !== undefined) {
    if (body.designation === null || body.designation === "") {
      data.designation = null;
    } else if (!isValidDesignation(body.designation)) {
      throw new HTTPException(400, { message: "Invalid designation" });
    } else {
      data.designation = body.designation;
    }
  }

  const user = await prisma.user.update({
    where: { id: authUser.sub },
    data,
    select: publicUserSelect,
  });

  return c.json({ user: toPublicUser(user) });
});

authRoutes.delete("/me", requireAuth, async (c) => {
  const authUser = c.get("user");
  const userId = authUser.sub;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });

  if (!user) {
    throw new HTTPException(404, { message: "User not found" });
  }

  await prisma.$transaction(async (tx) => {
    // 1. Delete audit logs that reference userId directly (non-FK tables)
    await tx.stockActivityLog.deleteMany({
      where: { userId },
    });
    await tx.logbookActivity.deleteMany({
      where: { userId },
    });
    await tx.notebookActivityLog.deleteMany({
      where: {
        OR: [{ userId }, { targetUserId: userId }],
      },
    });

    // 2. Delete maintenance rules created by this user
    await tx.maintenanceRule.deleteMany({
      where: { createdById: userId },
    });

    // 3. Delete OTP codes for this user's email if present
    if (user.email) {
      await tx.otpCode.deleteMany({
        where: { email: user.email },
      });
    }

    // 4. Delete the User record (Prisma onDelete: Cascade deletes all associated user data across all tables)
    await tx.user.delete({
      where: { id: userId },
    });
  });

  clearAuthCookies(c);

  return c.json({
    success: true,
    message: "Your account and all associated data have been permanently deleted.",
  });
});

type SendOtpBody = {
  email?: string;
  purpose?: string;
};

type VerifyOtpBody = {
  email?: string;
  code?: string;
  purpose?: string;
};

const CODE_SENT = { success: true, message: "Verification OTP code sent to your email address" };

authRoutes.post("/send-otp", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as SendOtpBody;
  const email = parseEmail(body.email);
  const purpose = parseOtpPurpose(body.purpose, "REGISTRATION");
  await limitCodeRequests(c, email);

  if (purpose === "REGISTRATION") {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser && !isUnclaimedAccount(existingUser)) {
      // Same answer as for a new address; the owner is told by email instead.
      sendExistingAccountEmail({ to: email }).catch((err) =>
        console.error("[auth] Failed to send account notice:", err)
      );
      return c.json(CODE_SENT);
    }
  }

  const code = await issueOtp(email, purpose);
  const sent = await sendOtpEmail({ to: email, code, purpose });
  if (!sent && isEmailConfigured()) {
    throw new HTTPException(500, {
      message: "Failed to deliver OTP email via Brevo. Please check Brevo credentials and sender domain.",
    });
  }

  return c.json(CODE_SENT);
});

authRoutes.post("/verify-otp", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as VerifyOtpBody;
  if (!body.email || !body.code) {
    throw new HTTPException(400, { message: "Email and OTP code are required" });
  }

  const email = parseEmail(body.email);
  const code = String(body.code).trim();
  const purpose = parseOtpPurpose(body.purpose, "LOGIN");

  if (!/^\d{6}$/.test(code)) {
    throw new HTTPException(400, { message: "OTP must be a 6-digit number" });
  }

  await rateLimit(`otp-verify-ip:${getClientIp(c)}`, 60, FIFTEEN_MINUTES);
  const storedOtp = await findValidOtp(c, email, code, purpose);

  if (!storedOtp) {
    throw new HTTPException(400, { message: "Invalid or expired OTP code" });
  }

  await prisma.otpCode.deleteMany({
    where: { email, purpose },
  });

  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        name: email.split("@")[0],
      },
    });

    notifyNewUserRegistered({
      userId: user.id,
      userName: user.name || user.email?.split("@")[0] || user.email || "",
      userEmail: user.email || "",
      signupMethod: "otp",
    }).catch((err) => console.error("[auth] Failed to send welcome email (OTP):", err));
  }

  return signIn(c, user);
});

// ─── Password reset ──────────────────────────────────────────────────────────

const RESET_SENT = {
  success: true,
  message: "If that email has an account, we have sent it a code to reset the password.",
};

authRoutes.post("/password/request", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string };
  const email = parseEmail(body.email);
  await limitCodeRequests(c, email);

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const code = await issueOtp(email, "PASSWORD_RESET");
    // Not awaited: a slower answer would reveal that the account exists.
    sendOtpEmail({ to: email, code, purpose: "PASSWORD_RESET" }).catch((err) =>
      console.error("[auth] Failed to send reset code:", err)
    );
  }
  return c.json(RESET_SENT);
});

authRoutes.post("/password/reset", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string; password?: string };
  const email = parseEmail(body.email);
  const code = String(body.code ?? "").trim();
  const password = typeof body.password === "string" ? body.password : "";
  assertStrongPassword(password, email);
  await rateLimit(`reset-ip:${getClientIp(c)}`, 30, FIFTEEN_MINUTES);

  const stored = /^\d{6}$/.test(code) ? await findValidOtp(c, email, code, "PASSWORD_RESET") : null;
  const user = stored ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!stored || !user) {
    throw new HTTPException(400, { message: "Invalid or expired code" });
  }

  // Deleting first makes the code single-use even under simultaneous requests.
  const consumed = await prisma.otpCode.deleteMany({ where: { id: stored.id } });
  if (consumed.count !== 1) throw new HTTPException(400, { message: "Invalid or expired code" });

  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
  await revokeUserSessions(user.id);
  await clearLimit(`login-fail:${email}`);
  clearAuthCookies(c);
  recordSecurityEvent(c, {
    type: "PASSWORD_RESET",
    severity: user.role === "ADMIN" ? "HIGH" : "LOW",
    message: "A password was reset with an emailed code and all devices were signed out.",
    userId: user.id,
    email,
  });
  sendPasswordChangedEmail({ to: email }).catch((err) =>
    console.error("[auth] Failed to send password notice:", err)
  );
  return c.json({ success: true });
});

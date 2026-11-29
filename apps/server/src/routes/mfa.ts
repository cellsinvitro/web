import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { authenticate } from "../lib/request-context.js";
import { CodedError } from "../lib/errors.js";
import { assertNotLocked, clearLimit, recordFailure } from "../lib/rate-limit.js";
import { recordSecurityEvent } from "../lib/security-events.js";
import { open, seal } from "../lib/secretbox.js";
import { revokeUserSessions } from "../lib/session.js";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from "../lib/totp.js";

/** Two-factor sign-in for administrators. */
export const mfaRoutes = new Hono<{ Variables: AuthVariables }>();
mfaRoutes.use("*", requireAuth);

const WINDOW = 15 * 60 * 1000;
const MAX_FAILURES = 5;
/** A stolen older session must not be able to enrol an attacker's phone. */
const SETUP_SESSION_AGE_MS = 15 * 60 * 1000;

async function currentAdmin(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== "ADMIN") {
    throw new HTTPException(403, { message: "Two-factor sign-in is set up for administrators" });
  }
  return user;
}

async function readCode(c: { req: { json: () => Promise<unknown> } }) {
  const body = (await c.req.json().catch(() => ({}))) as { code?: unknown };
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code) throw new HTTPException(400, { message: "Enter the code" });
  return code;
}

async function markVerified(sessionId: string) {
  await prisma.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: new Date() } });
}

mfaRoutes.get("/status", async (c) => {
  const auth = (await authenticate(c))!;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.userId },
    select: { role: true, totpEnabledAt: true, recoveryCodes: true },
  });
  return c.json({
    required: user.role === "ADMIN",
    enrolled: Boolean(user.totpEnabledAt),
    verified: auth.mfaVerified,
    recoveryCodesLeft: user.recoveryCodes.length,
  });
});

mfaRoutes.post("/setup", async (c) => {
  const auth = (await authenticate(c))!;
  const user = await currentAdmin(auth.userId);
  if (user.totpEnabledAt) {
    throw new HTTPException(409, { message: "Two-factor sign-in is already set up" });
  }
  const session = await prisma.session.findUniqueOrThrow({ where: { id: auth.sessionId } });
  if (Date.now() - session.createdAt.getTime() > SETUP_SESSION_AGE_MS) {
    throw new CodedError(403, "REAUTH_REQUIRED", "For your safety, sign out, sign in again, then set up two-factor sign-in.");
  }

  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { totpSecret: seal(secret) } });
  const url = otpauthUrl(secret, user.email);
  return c.json({ secret, otpauthUrl: url, qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});

mfaRoutes.post("/enable", async (c) => {
  const auth = (await authenticate(c))!;
  const user = await currentAdmin(auth.userId);
  const code = await readCode(c);
  if (user.totpEnabledAt || !user.totpSecret) {
    throw new HTTPException(409, { message: "Start the setup again" });
  }
  const key = `mfa-fail:${user.id}`;
  await assertNotLocked(key, MAX_FAILURES, WINDOW, "Too many incorrect codes.");

  const step = verifyTotp(open(user.totpSecret), code, null);
  if (step === null) {
    await recordFailure(key, WINDOW);
    throw new HTTPException(400, { message: "That code is not correct. Check the time on your phone and try again." });
  }
  await clearLimit(key);

  const recoveryCodes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: user.id },
    data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: recoveryCodes.map(hashRecoveryCode) },
  });
  await markVerified(auth.sessionId);
  // Anything signed in before the second factor existed must sign in again.
  await revokeUserSessions(user.id, auth.sessionId);
  recordSecurityEvent(c, {
    type: "MFA_ENABLED",
    severity: "HIGH",
    message: "Two-factor sign-in was set up for an administrator. If this was not you, act now.",
    userId: user.id,
    email: user.email,
  });
  return c.json({ recoveryCodes });
});

mfaRoutes.post("/verify", async (c) => {
  const auth = (await authenticate(c))!;
  const user = await currentAdmin(auth.userId);
  const code = await readCode(c);
  if (!user.totpEnabledAt || !user.totpSecret) {
    throw new CodedError(403, "MFA_SETUP_REQUIRED", "Set up two-factor sign-in first.");
  }
  const key = `mfa-fail:${user.id}`;
  await assertNotLocked(key, MAX_FAILURES, WINDOW, "Too many incorrect codes.");

  let accepted = false;
  const step = verifyTotp(open(user.totpSecret), code, user.totpLastStep);
  if (step !== null) {
    // Conditional update: the same code cannot be accepted by two requests.
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    accepted = claimed.count === 1;
  } else {
    const hash = hashRecoveryCode(code);
    if (user.recoveryCodes.includes(hash)) {
      const claimed = await prisma.user.updateMany({
        where: { id: user.id, recoveryCodes: { has: hash } },
        data: { recoveryCodes: user.recoveryCodes.filter((entry) => entry !== hash) },
      });
      accepted = claimed.count === 1;
      if (accepted) {
        recordSecurityEvent(c, {
          type: "MFA_RECOVERY_CODE_USED",
          severity: "HIGH",
          message: "A two-factor recovery code was used to sign in.",
          userId: user.id,
          email: user.email,
        });
      }
    }
  }

  if (!accepted) {
    const failures = await recordFailure(key, WINDOW);
    if (failures === MAX_FAILURES) {
      recordSecurityEvent(c, {
        type: "MFA_LOCKOUT",
        severity: "HIGH",
        message: "Repeated wrong two-factor codes for an administrator. The password may be known to someone else.",
        userId: user.id,
        email: user.email,
      });
    }
    throw new HTTPException(400, { message: "That code is not correct" });
  }

  await clearLimit(key);
  await markVerified(auth.sessionId);
  return c.json({ success: true });
});

mfaRoutes.post("/recovery-codes", async (c) => {
  const auth = (await authenticate(c))!;
  const user = await currentAdmin(auth.userId);
  if (!user.totpEnabledAt || !auth.mfaVerified) {
    throw new CodedError(403, "MFA_REQUIRED", "Verify your two-factor code first.");
  }
  const recoveryCodes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: user.id },
    data: { recoveryCodes: recoveryCodes.map(hashRecoveryCode) },
  });
  return c.json({ recoveryCodes });
});

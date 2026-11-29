import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getCookie, setCookie } from "hono/cookie";
import { prisma } from "../lib/prisma.js";
import { HANDOFF_COOKIE, setAuthCookies, tokenBody } from "../lib/cookies.js";
import { issueTokenPair } from "../lib/session.js";
import { notifyNewUserRegistered } from "../lib/email.js";

const STATE_COOKIE = "oauth_state";
const REDIRECT_COOKIE = "oauth_redirect";
const APP_FLOW_COOKIE = "oauth_app";
const STATE_MAX_AGE = 60 * 10;

type GoogleTokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

type GoogleUserInfo = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
};

function frontendOrigin() {
  return (process.env.FRONTEND_ORIGIN || "http://localhost:3001").replace(
    /\/$/,
    ""
  );
}

function googleRedirectUri() {
  return (
    process.env.GOOGLE_REDIRECT_URI ||
    `${frontendOrigin()}/api/auth/google/callback`
  );
}

function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new HTTPException(503, {
      message: "Google sign-in is not configured",
    });
  }

  return {
    clientId,
    clientSecret,
    redirectUri: googleRedirectUri(),
  };
}

function redirectToLogin(error: string) {
  return `${frontendOrigin()}/login?error=${encodeURIComponent(error)}`;
}

function safeRedirectPath(value: string | undefined) {
  if (value?.startsWith("/") && !value.startsWith("//")) {
    return value;
  }
  return "/dashboard";
}

function cookieBase() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    path: "/",
    httpOnly: true,
    secure: isProd,
    sameSite: "Lax" as const,
  };
}

export const googleAuthRoutes = new Hono();

googleAuthRoutes.get("/", (c) => {
  let clientId: string;
  let redirectUri: string;
  try {
    ({ clientId, redirectUri } = googleConfig());
  } catch {
    return c.redirect(redirectToLogin("google_config"));
  }
  const state = randomBytes(32).toString("base64url");
  const redirectPath = safeRedirectPath(c.req.query("redirect"));
  // The website always names a return page. The mobile app's in-app browser does
  // not, and needs to receive a token once after signing in.
  if (c.req.query("redirect") === undefined) {
    setCookie(c, APP_FLOW_COOKIE, "1", { ...cookieBase(), maxAge: STATE_MAX_AGE });
  } else {
    setCookie(c, APP_FLOW_COOKIE, "", { ...cookieBase(), maxAge: 0 });
  }

  setCookie(c, STATE_COOKIE, state, {
    ...cookieBase(),
    maxAge: STATE_MAX_AGE,
  });
  setCookie(c, REDIRECT_COOKIE, redirectPath, {
    ...cookieBase(),
    maxAge: STATE_MAX_AGE,
  });

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");

  return c.redirect(url.toString());
});

googleAuthRoutes.get("/callback", async (c) => {
  const errorParam = c.req.query("error");
  if (errorParam) {
    return c.redirect(redirectToLogin("google_denied"));
  }

  const code = c.req.query("code");
  const state = c.req.query("state");
  const expectedState = getCookie(c, STATE_COOKIE);

  if (!code || !state || !expectedState || state !== expectedState) {
    return c.redirect(redirectToLogin("google"));
  }

  const redirectPath = safeRedirectPath(getCookie(c, REDIRECT_COOKIE));

  setCookie(c, STATE_COOKIE, "", {
    ...cookieBase(),
    maxAge: 0,
  });
  setCookie(c, REDIRECT_COOKIE, "", {
    ...cookieBase(),
    maxAge: 0,
  });

  try {
    const { clientId, clientSecret, redirectUri } = googleConfig();
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenData = (await tokenResponse.json()) as GoogleTokenResponse;
    if (!tokenResponse.ok || !tokenData.access_token) {
      return c.redirect(redirectToLogin("google"));
    }

    const profileResponse = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      }
    );
    const profile = (await profileResponse.json()) as GoogleUserInfo;

    if (
      !profileResponse.ok ||
      !profile.sub ||
      !profile.email ||
      profile.email_verified === false
    ) {
      return c.redirect(redirectToLogin("google_email"));
    }

    const email = profile.email.trim().toLowerCase();
    const name = profile.name?.trim() || null;
    const avatarUrl = profile.picture?.trim() || null;

    let user = await prisma.user.findUnique({
      where: { googleId: profile.sub },
    });

    if (user) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          name: name || user.name,
          avatarUrl: avatarUrl || user.avatarUrl,
        },
      });
    } else {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        user = await prisma.user.update({
          where: { id: existing.id },
          data: {
            googleId: profile.sub,
            name: existing.name || name,
            avatarUrl: avatarUrl || existing.avatarUrl,
          },
        });
      } else {
        user = await prisma.user.create({
          data: {
            email,
            name,
            googleId: profile.sub,
            avatarUrl,
          },
        });

        notifyNewUserRegistered({
          userId: user.id,
          userName: user.name || user.email?.split("@")[0] || user.email || "",
          userEmail: user.email || "",
          signupMethod: "google",
        }).catch((err) =>
          console.error("[auth] Failed to send welcome email (Google):", err)
        );
      }
    }

    const tokens = await issueTokenPair(user, c);
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);
    if (getCookie(c, APP_FLOW_COOKIE)) {
      setCookie(c, APP_FLOW_COOKIE, "", { ...cookieBase(), maxAge: 0 });
      setCookie(c, HANDOFF_COOKIE, "1", { ...cookieBase(), maxAge: 120 });
    }
    return c.redirect(`${frontendOrigin()}${redirectPath}`);
  } catch {
    return c.redirect(redirectToLogin("google"));
  }
});


type GoogleNativeAuthBody = {
  idToken?: string;
  user?: {
    email?: string;
    name?: string;
    avatarUrl?: string;
  };
};

/**
 * Accept the configured web client, any extra IDs listed in
 * GOOGLE_ALLOWED_CLIENT_IDS (comma separated), and other OAuth clients from the
 * same Google Cloud project (shared numeric prefix), which the mobile app uses.
 */
function isTrustedGoogleToken(audience: string | undefined, issuer: string | undefined) {
  if (!audience) return false;
  if (issuer !== "accounts.google.com" && issuer !== "https://accounts.google.com") return false;

  const primary = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const extra = (process.env.GOOGLE_ALLOWED_CLIENT_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (audience === primary || extra.includes(audience)) return true;

  const projectNumber = /^(\d+)-/.exec(primary)?.[1];
  return Boolean(
    projectNumber &&
      audience.startsWith(`${projectNumber}-`) &&
      audience.endsWith(".apps.googleusercontent.com")
  );
}

async function handleGoogleNativeAuth(c: any) {
  const body = (await c.req.json().catch(() => ({}))) as GoogleNativeAuthBody;
  const { idToken } = body;

  if (!idToken) {
    throw new HTTPException(400, { message: "Google idToken is required" });
  }

  // Verify the ID token via Google's tokeninfo API
  const tokenInfoRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );

  if (!tokenInfoRes.ok) {
    throw new HTTPException(401, { message: "Invalid or expired Google token" });
  }

  const tokenInfo = (await tokenInfoRes.json()) as {
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
    name?: string;
    picture?: string;
  };

  // A valid Google token is not enough: it must have been issued to OUR app.
  // Otherwise any other site's "Sign in with Google" token would log in here.
  if (!isTrustedGoogleToken(tokenInfo.aud, tokenInfo.iss)) {
    throw new HTTPException(401, { message: "Google token was not issued for this application" });
  }

  if (!tokenInfo.sub || !tokenInfo.email) {
    throw new HTTPException(400, { message: "Invalid Google token payload" });
  }

  const isVerified =
    tokenInfo.email_verified === true || tokenInfo.email_verified === "true";
  if (!isVerified) {
    throw new HTTPException(400, { message: "Google email is not verified" });
  }

  const email = tokenInfo.email.trim().toLowerCase();
  const name =
    tokenInfo.name?.trim() || body.user?.name?.trim() || email.split("@")[0];
  const avatarUrl =
    tokenInfo.picture?.trim() || body.user?.avatarUrl?.trim() || null;

  let user = await prisma.user.findUnique({
    where: { googleId: tokenInfo.sub },
  });

  if (user) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        name: name || user.name,
        avatarUrl: avatarUrl || user.avatarUrl,
      },
    });
  } else {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      user = await prisma.user.update({
        where: { id: existing.id },
        data: {
          googleId: tokenInfo.sub,
          name: existing.name || name,
          avatarUrl: avatarUrl || existing.avatarUrl,
        },
      });
    } else {
      user = await prisma.user.create({
        data: {
          email,
          name,
          googleId: tokenInfo.sub,
          avatarUrl,
        },
      });

      notifyNewUserRegistered({
        userId: user.id,
        userName: user.name || user.email?.split("@")[0] || user.email || "",
        userEmail: user.email || "",
        signupMethod: "google",
      }).catch((err) =>
        console.error("[auth] Failed to send welcome email (Google Native):", err)
      );
    }
  }

  const tokens = await issueTokenPair(user, c);
  setAuthCookies(c, tokens.accessToken, tokens.refreshToken);
  return c.json({
    user: tokens.user,
    expiresIn: tokens.expiresIn,
    ...tokenBody(c, tokens, true),
  });
}

// POST /auth/google (Mobile Native Google Sign-In)
googleAuthRoutes.post("/", handleGoogleNativeAuth);
googleAuthRoutes.post("/token", handleGoogleNativeAuth);

import { randomBytes } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { getAccessExpiresInSeconds, getRefreshExpiresIn, parseDurationToMs } from "./jwt.js";

export const ACCESS_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";
/** Readable by the web app, which echoes it in a header to prove same origin. */
export const CSRF_COOKIE = "csrf_token";
/** Set briefly after the mobile app's in-app Google sign-in. */
export const HANDOFF_COOKIE = "token_handoff";

export function cookieBase() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    path: "/",
    httpOnly: true,
    secure: isProd,
    sameSite: "Lax" as const,
  };
}

function refreshMaxAge() {
  return Math.floor(parseDurationToMs(getRefreshExpiresIn()) / 1000);
}

export function setCsrfCookie(c: Context) {
  setCookie(c, CSRF_COOKIE, randomBytes(24).toString("base64url"), {
    ...cookieBase(),
    httpOnly: false,
    maxAge: refreshMaxAge(),
  });
}

export function setAuthCookies(
  c: Context,
  accessToken: string,
  refreshToken: string
) {
  setCookie(c, ACCESS_COOKIE, accessToken, {
    ...cookieBase(),
    maxAge: getAccessExpiresInSeconds(),
  });
  setCookie(c, REFRESH_COOKIE, refreshToken, {
    ...cookieBase(),
    maxAge: refreshMaxAge(),
  });
  // Keep an existing value so that other open tabs stay valid.
  const existing = getCookie(c, CSRF_COOKIE);
  if (existing) {
    setCookie(c, CSRF_COOKIE, existing, { ...cookieBase(), httpOnly: false, maxAge: refreshMaxAge() });
  } else {
    setCsrfCookie(c);
  }
}

export function clearAuthCookies(c: Context) {
  deleteCookie(c, ACCESS_COOKIE, { path: "/" });
  deleteCookie(c, REFRESH_COOKIE, { path: "/" });
  deleteCookie(c, CSRF_COOKIE, { path: "/" });
}

export function getBearerToken(c: Context) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
}

export function getAccessTokenFromRequest(c: Context) {
  return getBearerToken(c) || getCookie(c, ACCESS_COOKIE) || null;
}

export function getRefreshTokenFromRequest(c: Context, bodyToken?: string) {
  return bodyToken?.trim() || getCookie(c, REFRESH_COOKIE) || null;
}

/**
 * Whether the request came from a web page. Browsers add these headers
 * themselves and scripts cannot remove them; our web proxy adds its own marker.
 */
export function isBrowserRequest(c: Context) {
  return Boolean(
    c.req.header("x-browser-client") || c.req.header("origin") || c.req.header("sec-fetch-site")
  );
}

/**
 * Web pages rely on HttpOnly cookies, so tokens are left out of their response
 * bodies where an injected script could read them. The mobile app receives them.
 */
export function tokenBody(c: Context, tokens: { accessToken: string; refreshToken: string }, includeRefresh = false) {
  if (isBrowserRequest(c)) {
    if (!getCookie(c, HANDOFF_COOKIE)) return {};
    deleteCookie(c, HANDOFF_COOKIE, { path: "/" });
  }
  return {
    accessToken: tokens.accessToken,
    ...(includeRefresh ? { refreshToken: tokens.refreshToken } : {}),
  };
}

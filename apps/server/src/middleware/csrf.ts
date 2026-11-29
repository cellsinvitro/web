import { timingSafeEqual } from "node:crypto";
import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  REFRESH_COOKIE,
  getBearerToken,
  isBrowserRequest,
} from "../lib/cookies.js";
import { CodedError } from "../lib/errors.js";
import { getClientIp } from "../lib/rate-limit.js";
import { recordSecurityEvent } from "../lib/security-events.js";

/** Routes that do not act on an existing cookie session. */
const EXEMPT = [
  /^\/auth\/(login|register|send-otp|verify-otp|refresh)$/,
  /^\/auth\/password\/(request|reset)$/,
  /^\/auth\/google(\/token)?$/,
  /^\/activity\/page$/,
  /^\/webhooks\//,
];

function matches(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Double-submit protection: a change authorised by cookies must also carry the
 * CSRF cookie's value in a header, which another website cannot read or set.
 * Requests using an Authorization header are not vulnerable and are skipped.
 */
export const csrfMiddleware = createMiddleware(async (c, next) => {
  const method = c.req.method;
  const unsafe = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  const usesCookies =
    !getBearerToken(c) && Boolean(getCookie(c, ACCESS_COOKIE) || getCookie(c, REFRESH_COOKIE));

  if (unsafe && usesCookies && isBrowserRequest(c) && !EXEMPT.some((pattern) => pattern.test(c.req.path))) {
    const cookie = getCookie(c, CSRF_COOKIE);
    const header = c.req.header("x-csrf-token");
    if (!cookie || !header || !matches(cookie, header)) {
      // A missing token is normal once after an upgrade; a wrong one is not.
      if (cookie && header) {
        recordSecurityEvent(c, {
          type: "CSRF_REJECTED",
          severity: "MEDIUM",
          message: `A request to ${c.req.path.slice(0, 100)} carried the wrong anti-forgery token.`,
          dedupeKey: getClientIp(c),
        });
      }
      throw new CodedError(403, "CSRF", "Your session security token is out of date. Please try again.");
    }
  }

  await next();
});

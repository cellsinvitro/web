import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { UserRole } from "../generated/prisma/client.js";
import { requestStorage as storage, type RequestAuth } from "./request-store.js";
import { getClientIp } from "./rate-limit.js";
import { prisma } from "./prisma.js";
import { getAccessTokenFromRequest } from "./cookies.js";
import { verifyAccessToken } from "./jwt.js";

const cache = new WeakMap<Request, Promise<RequestAuth | null>>();
const TOUCH_EVERY_MS = 5 * 60 * 1000;

/** The only requests an upload token may make. */
const UPLOAD_ROUTES = /^\/admin\/courses\/[^/]+\/(video-upload-signature|modules(\/[^/]+(\/quiz-import)?)?)$/;

export const requestContextMiddleware = createMiddleware(async (c, next) => {
  await storage.run({ auth: null, ip: getClientIp(c) }, next);
});

export { currentRequest } from "./request-store.js";
export type { RequestAuth } from "./request-store.js";

async function load(c: Context): Promise<RequestAuth | null> {
  const token = getAccessTokenFromRequest(c);
  if (!token) return null;

  let payload;
  try {
    payload = await verifyAccessToken(token);
  } catch {
    return null;
  }
  if (
    payload.scope === "upload" &&
    !(UPLOAD_ROUTES.test(c.req.path) && (c.req.method === "POST" || c.req.method === "PATCH"))
  ) {
    return null;
  }

  // The session is checked on every request, so signing out or revoking a
  // device takes effect immediately rather than when the token expires.
  const session = await prisma.session.findUnique({
    where: { id: payload.sid },
    select: {
      userId: true,
      revokedAt: true,
      expiresAt: true,
      mfaVerifiedAt: true,
      lastUsedAt: true,
      user: { select: { email: true, role: true } },
    },
  });
  const now = Date.now();
  if (!session || session.userId !== payload.sub || session.revokedAt || session.expiresAt.getTime() <= now) {
    return null;
  }
  if (now - session.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    prisma.session
      .updateMany({ where: { id: payload.sid }, data: { lastUsedAt: new Date(now) } })
      .catch(() => {});
  }

  return {
    userId: session.userId,
    email: session.user.email,
    role: session.user.role,
    sessionId: payload.sid,
    mfaVerified: Boolean(session.mfaVerifiedAt),
  };
}

/** Resolve the signed-in user for a request (memoised). Null when signed out. */
export function authenticate(c: Context) {
  let result = cache.get(c.req.raw);
  if (!result) {
    result = load(c).then((auth) => {
      const store = storage.getStore();
      if (store) store.auth = auth;
      return auth;
    });
    cache.set(c.req.raw, result);
  }
  return result;
}

/**
 * The role to act on. An administrator who has not passed two-factor sign-in in
 * this session is treated as an ordinary user everywhere.
 */
export function effectiveRole(user: { id: string; role: UserRole }): UserRole {
  if (user.role !== "ADMIN") return user.role;
  const auth = storage.getStore()?.auth;
  if (auth && auth.userId === user.id && !auth.mfaVerified) return "USER";
  return user.role;
}

export function isVerifiedAdmin(auth: RequestAuth | null) {
  return Boolean(auth && auth.role === "ADMIN" && auth.mfaVerified);
}

import type { Context } from "hono";
import type { UserRole, Designation } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import {
  getAccessExpiresInSeconds,
  getRefreshExpiresIn,
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "./jwt.js";
import { getClientIp } from "./rate-limit.js";
import { recordSecurityEvent } from "./security-events.js";

/** Two tabs may refresh with the same token at once; this is not theft. */
const REUSE_GRACE_MS = 20 * 1000;

type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  avatarUrl?: string | null;
  designation?: Designation | null;
  role: UserRole;
  createdAt?: Date;
};

async function createSession(c: Context, user: SessionUser) {
  const ip = getClientIp(c);
  if (user.role === "ADMIN") {
    const [any, sameAddress] = await Promise.all([
      prisma.session.count({ where: { userId: user.id } }),
      prisma.session.count({ where: { userId: user.id, ip } }),
    ]);
    if (any > 0 && sameAddress === 0) {
      recordSecurityEvent(c, {
        type: "ADMIN_NEW_ADDRESS",
        severity: "HIGH",
        message: "An administrator signed in from a network address not seen before.",
        userId: user.id,
        email: user.email,
      });
    }
  }

  // Tidy this user's long-dead sessions as new ones are made.
  await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });

  return prisma.session.create({
    data: {
      userId: user.id,
      ip,
      userAgent: c.req.header("user-agent")?.slice(0, 300) || null,
      expiresAt: new Date(Date.now() + parseDurationToMs(getRefreshExpiresIn())),
    },
  });
}

export async function issueTokenPair(user: SessionUser, c: Context, existingSessionId?: string) {
  const sessionId = existingSessionId ?? (await createSession(c, user)).id;
  const accessToken = await signAccessToken({ sub: user.id, email: user.email, sid: sessionId });
  const { token: refreshToken, expiresAt } = await signRefreshToken(user.id);

  await prisma.refreshToken.create({
    data: { tokenHash: hashToken(refreshToken), userId: user.id, sessionId, expiresAt },
  });
  await prisma.session.update({
    where: { id: sessionId },
    data: { expiresAt, lastUsedAt: new Date() },
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
      designation: user.designation ?? null,
      role: user.role,
      createdAt: user.createdAt?.toISOString(),
    },
    accessToken,
    refreshToken,
    expiresIn: getAccessExpiresInSeconds(),
  };
}

/**
 * Exchange a refresh token for a new pair. A token presented a second time
 * (outside a short grace period) revokes the whole session.
 * Returns null when the caller must sign in again.
 */
export async function rotateRefreshToken(c: Context, refreshToken: string) {
  let payload;
  try {
    payload = await verifyRefreshToken(refreshToken);
  } catch {
    return null;
  }

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(refreshToken) },
    include: { user: true, session: true },
  });
  if (!stored || stored.userId !== payload.sub || stored.expiresAt.getTime() <= Date.now()) return null;
  if (stored.session?.revokedAt) return null;

  if (stored.usedAt) {
    if (Date.now() - stored.usedAt.getTime() > REUSE_GRACE_MS) {
      if (stored.sessionId) await revokeSession(stored.sessionId);
      recordSecurityEvent(c, {
        type: "REFRESH_TOKEN_REUSE",
        severity: "HIGH",
        message: "A used sign-in token was presented again, so that session was ended. The token may have been copied.",
        userId: stored.userId,
        email: stored.user.email,
      });
      return null;
    }
  } else {
    await prisma.refreshToken.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  await prisma.refreshToken.deleteMany({
    where: { userId: stored.userId, expiresAt: { lt: new Date() } },
  });

  // Tokens issued before sessions existed get one on their first renewal.
  return issueTokenPair(stored.user, c, stored.sessionId ?? undefined);
}

export async function revokeSession(sessionId: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeUserSessions(userId: string, exceptSessionId?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
  // Pre-session tokens have no session to revoke.
  await prisma.refreshToken.deleteMany({ where: { userId, sessionId: null } });
}

export async function revokeByRefreshToken(refreshToken: string) {
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(refreshToken) },
  });
  if (!stored) return;
  if (stored.sessionId) await revokeSession(stored.sessionId);
  else await prisma.refreshToken.delete({ where: { id: stored.id } });
}

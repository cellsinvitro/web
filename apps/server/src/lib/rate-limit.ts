import { createHash, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { getConnInfo } from "@hono/node-server/conninfo";
import { prisma } from "./prisma.js";

/**
 * Fixed-window rate limiting kept in the database, so counts survive restarts
 * and are shared by every server instance. Keys are hashed because they contain
 * email and network addresses.
 */

type Counter = { count: number; resetAt: Date };

const PURGE_EVERY_MS = 10 * 60 * 1000;
let lastPurge = 0;

function hashKey(key: string) {
  const prefix = key.split(":")[0];
  return `${prefix}:${createHash("sha256").update(key).digest("hex").slice(0, 40)}`;
}

function purgeExpired() {
  const now = Date.now();
  if (now - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = now;
  prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date(now) } } }).catch(() => {});
}

/** Atomically add `amount` to a counter, starting a new window if it expired. */
async function bump(key: string, windowMs: number, amount: 0 | 1): Promise<Counter> {
  purgeExpired();
  const now = new Date();
  // Sent as UTC text so the database's own time zone cannot skew comparisons.
  const nowText = now.toISOString();
  const resetText = new Date(now.getTime() + windowMs).toISOString();
  const rows = await prisma.$queryRaw<Counter[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    VALUES (${hashKey(key)}, ${amount}::int, ${resetText}::timestamp)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."resetAt" <= ${nowText}::timestamp
                THEN ${amount}::int ELSE "RateLimit"."count" + ${amount}::int END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${nowText}::timestamp
                  THEN ${resetText}::timestamp ELSE "RateLimit"."resetAt" END
    RETURNING "count", "resetAt"`;
  return rows[0]!;
}

function tooMany(counter: Counter, message: string): never {
  const seconds = Math.max(1, Math.ceil((counter.resetAt.getTime() - Date.now()) / 1000));
  const wait = seconds > 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
  throw new HTTPException(429, { message: `${message} Try again in ${wait}.` });
}

/** Count one hit and throw 429 once more than `max` hits land in the window. */
export async function rateLimit(key: string, max: number, windowMs: number, message = "Too many requests.") {
  const counter = await bump(key, windowMs, 1);
  if (counter.count > max) tooMany(counter, message);
}

/** True for the first call in each window; used to avoid repeating alerts. */
export async function firstInWindow(key: string, windowMs: number) {
  return (await bump(key, windowMs, 1)).count === 1;
}

/** Throw 429 if the key already has `max` recorded failures. Does not count a hit. */
export async function assertNotLocked(key: string, max: number, windowMs: number, message = "Too many failed attempts.") {
  const counter = await bump(key, windowMs, 0);
  if (counter.count >= max) tooMany(counter, message);
  return counter.count;
}

/** Record a failure and return how many there now are in this window. */
export async function recordFailure(key: string, windowMs: number) {
  return (await bump(key, windowMs, 1)).count;
}

export async function clearLimit(key: string) {
  await prisma.rateLimit.deleteMany({ where: { key: hashKey(key) } });
}

function sameSecret(given: string | undefined, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The caller's address.
 * - Requests from our web proxy prove themselves with PROXY_SHARED_SECRET and
 *   name the visitor in x-client-ip.
 * - Otherwise TRUSTED_PROXY_HOPS says how many load balancers append to
 *   X-Forwarded-For, so the entry they added can be trusted.
 * - With neither configured the header is only a best guess.
 */
export function getClientIp(c: Context) {
  const secret = process.env.PROXY_SHARED_SECRET?.trim();
  if (secret && sameSecret(c.req.header("x-proxy-secret"), secret)) {
    const named = c.req.header("x-client-ip")?.trim();
    if (named) return named.slice(0, 64);
  }

  const chain = (c.req.header("x-forwarded-for") || "").split(",").map((part) => part.trim()).filter(Boolean);
  const hops = Number(process.env.TRUSTED_PROXY_HOPS);
  if (Number.isInteger(hops) && hops > 0 && chain.length >= hops) {
    return chain[chain.length - hops]!.slice(0, 64);
  }

  const forwarded = chain[0] || c.req.header("x-real-ip")?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  try {
    return getConnInfo(c).remote.address || "unknown";
  } catch {
    return "unknown";
  }
}

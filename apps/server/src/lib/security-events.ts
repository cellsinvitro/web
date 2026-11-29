import type { Context } from "hono";
import { prisma } from "./prisma.js";
import { firstInWindow, getClientIp } from "./rate-limit.js";
import { notifySecurityAlert } from "./email.js";

export type Severity = "LOW" | "MEDIUM" | "HIGH";

const ONE_HOUR = 60 * 60 * 1000;

type SecurityEventInput = {
  type: string;
  severity: Severity;
  message: string;
  userId?: string | null;
  email?: string | null;
  /** Record at most once per hour for this key, to stop floods. */
  dedupeKey?: string;
};

async function save(c: Context | null, input: SecurityEventInput) {
  const { dedupeKey, ...event } = input;
  if (dedupeKey && !(await firstInWindow(`event:${event.type}:${dedupeKey}`, ONE_HOUR))) return;

  await prisma.securityEvent.create({
    data: { ...event, ip: c ? getClientIp(c) : null },
  });

  // Administrators are emailed about serious events, at most hourly per type.
  if (event.severity === "HIGH" && (await firstInWindow(`alert-mail:${event.type}`, ONE_HOUR))) {
    await notifySecurityAlert({ type: event.type, message: event.message, email: event.email ?? null });
  }
}

/** Never blocks or fails the request that triggered it. */
export function recordSecurityEvent(c: Context | null, input: SecurityEventInput) {
  save(c, input).catch((error) => console.error("[security] Failed to record event:", error));
}

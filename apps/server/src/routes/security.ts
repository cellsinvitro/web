import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { getClientIp, rateLimit } from "../lib/rate-limit.js";

/** Counters the web app asks the API to keep, so they are shared and durable. */
export const limitRoutes = new Hono();

limitRoutes.post("/chatbot", async (c) => {
  await rateLimit(`chatbot:${getClientIp(c)}`, 15, 60 * 1000, "Too many questions at once.");
  await rateLimit(`chatbot-day:${getClientIp(c)}`, 300, 24 * 60 * 60 * 1000, "Daily question limit reached.");
  return c.json({ ok: true });
});

export const adminSecurityRoutes = new Hono<{ Variables: AuthVariables }>();
adminSecurityRoutes.use("*", requireAuth, requireAdmin);

function pageParams(c: { req: { query: (name: string) => string | undefined } }) {
  const page = Math.max(1, Number.parseInt(c.req.query("page") || "1", 10) || 1);
  const pageSize = 25;
  return { page, pageSize, skip: (page - 1) * pageSize };
}

adminSecurityRoutes.get("/events", async (c) => {
  const { page, pageSize, skip } = pageParams(c);
  const where: Prisma.SecurityEventWhereInput =
    c.req.query("open") === "true" ? { acknowledgedAt: null } : {};
  const [total, openHigh, openAll, events] = await Promise.all([
    prisma.securityEvent.count({ where }),
    prisma.securityEvent.count({ where: { acknowledgedAt: null, severity: "HIGH" } }),
    prisma.securityEvent.count({ where: { acknowledgedAt: null } }),
    prisma.securityEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: pageSize }),
  ]);
  return c.json({
    events,
    open: { total: openAll, high: openHigh },
    pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
});

adminSecurityRoutes.post("/events/:id/acknowledge", async (c) => {
  const changed = await prisma.securityEvent.updateMany({
    where: { id: c.req.param("id"), acknowledgedAt: null },
    data: { acknowledgedAt: new Date(), acknowledgedBy: c.get("user").email },
  });
  if (changed.count !== 1) throw new HTTPException(404, { message: "Alert not found or already reviewed" });
  return c.json({ success: true });
});

adminSecurityRoutes.get("/audit", async (c) => {
  const { page, pageSize, skip } = pageParams(c);
  const search = c.req.query("search")?.trim();
  const where: Prisma.AuditLogWhereInput = search
    ? {
        OR: [
          { actorEmail: { contains: search, mode: "insensitive" } },
          { targetType: { contains: search, mode: "insensitive" } },
          { targetId: { contains: search, mode: "insensitive" } },
        ],
      }
    : {};
  const [total, entries] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: pageSize }),
  ]);
  return c.json({ entries, pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
});

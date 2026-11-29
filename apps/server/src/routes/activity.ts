import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { ACTIVITY_RETENTION_DAYS, recordActivity, userIdFromRequest } from "../lib/activity.js";
import { getClientIp, rateLimit } from "../lib/rate-limit.js";

// ─── Public: page view reporting ─────────────────────────────────────────────

export const activityRoutes = new Hono();

activityRoutes.post("/page", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { path?: unknown; visitorId?: unknown } | null;
  const path = typeof body?.path === "string" ? body.path : "";
  if (!path.startsWith("/") || path.length > 500) {
    throw new HTTPException(400, { message: "A page path is required" });
  }
  const visitorId =
    typeof body?.visitorId === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.visitorId)
      ? body.visitorId
      : null;

  // The identity always comes from the token, never from the request body.
  const userId = await userIdFromRequest(c);
  await rateLimit(`page-view:${userId || visitorId || getClientIp(c)}`, 120, 60 * 1000);

  recordActivity(c, { userId, visitorId, type: "PAGE_VIEW", action: "Viewed page", path });
  return c.json({ ok: true });
});

// ─── Admin: monitoring ───────────────────────────────────────────────────────

export const adminActivityRoutes = new Hono<{ Variables: AuthVariables }>();
adminActivityRoutes.use("*", requireAuth, requireAdmin);

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const userSelect = { select: { id: true, name: true, email: true, role: true } } as const;

function parseDate(value: string | undefined, endOfDay = false) {
  if (!value) return null;
  // Dates picked in the admin UI are India calendar days.
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}+05:30` : value
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

adminActivityRoutes.get("/", async (c) => {
  const page = Math.max(1, Number.parseInt(c.req.query("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(c.req.query("pageSize") || "50", 10) || 50));
  const userId = c.req.query("userId")?.trim();
  const visitorId = c.req.query("visitorId")?.trim();
  const type = c.req.query("type")?.trim();
  const search = c.req.query("search")?.trim();
  const from = parseDate(c.req.query("from"));
  const to = parseDate(c.req.query("to"), true);

  const where: Prisma.ActivityEventWhereInput = {
    ...(userId ? { userId } : {}),
    ...(visitorId ? { visitorId } : {}),
    ...(type === "PAGE_VIEW" || type === "ACTION" || type === "AUTH" ? { type } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(search
      ? {
          OR: [
            { action: { contains: search, mode: "insensitive" } },
            { path: { contains: search, mode: "insensitive" } },
            { user: { email: { contains: search, mode: "insensitive" } } },
            { user: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [total, events] = await Promise.all([
    prisma.activityEvent.count({ where }),
    prisma.activityEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: userSelect },
    }),
  ]);

  return c.json({
    events,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
});

adminActivityRoutes.get("/summary", async (c) => {
  const now = Date.now();
  const onlineSince = new Date(now - ONLINE_WINDOW_MS);
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000);

  const [recent, pageViews, actions, failed, activeUsers, topPages] = await Promise.all([
    prisma.activityEvent.findMany({
      where: { createdAt: { gte: onlineSince } },
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: { user: userSelect },
    }),
    prisma.activityEvent.count({ where: { createdAt: { gte: dayAgo }, type: "PAGE_VIEW" } }),
    prisma.activityEvent.count({ where: { createdAt: { gte: dayAgo }, type: { not: "PAGE_VIEW" } } }),
    prisma.activityEvent.count({ where: { createdAt: { gte: dayAgo }, status: { gte: 400 } } }),
    prisma.activityEvent.groupBy({
      by: ["userId"],
      where: { createdAt: { gte: dayAgo }, userId: { not: null } },
    }),
    prisma.activityEvent.groupBy({
      by: ["path"],
      where: { createdAt: { gte: dayAgo }, type: "PAGE_VIEW" },
      _count: { path: true },
      orderBy: { _count: { path: "desc" } },
      take: 8,
    }),
  ]);

  // One row per person (or anonymous browser) seen in the last few minutes.
  const online = new Map<string, (typeof recent)[number] & { currentPage: string | null }>();
  for (const event of recent) {
    const key = event.userId || event.visitorId;
    if (!key) continue;
    const existing = online.get(key);
    if (!existing) {
      online.set(key, { ...event, currentPage: event.type === "PAGE_VIEW" ? event.path : null });
    } else if (!existing.currentPage && event.type === "PAGE_VIEW") {
      existing.currentPage = event.path;
    }
  }

  return c.json({
    retentionDays: ACTIVITY_RETENTION_DAYS,
    last24Hours: { pageViews, actions, failed, signedInUsers: activeUsers.length },
    topPages: topPages.map((row) => ({ path: row.path, views: row._count.path })),
    online: [...online.values()].map((event) => ({
      key: event.userId || event.visitorId,
      user: event.user,
      visitorId: event.visitorId,
      currentPage: event.currentPage,
      lastAction: event.action,
      lastPath: event.path,
      lastSeenAt: event.createdAt,
    })),
  });
});

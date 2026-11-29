import { createMiddleware } from "hono/factory";
import type { Context } from "hono";
import { prisma } from "./prisma.js";
import { authenticate } from "./request-context.js";
import { getClientIp } from "./rate-limit.js";

/**
 * Activity recording for the admin monitoring page. Only what happened is
 * stored (who, which action, which path, outcome) — never request bodies,
 * query strings, passwords or tokens.
 */

export const ACTIVITY_RETENTION_DAYS = 90;
const ONE_DAY = 24 * 60 * 60 * 1000;

export type ActivityType = "PAGE_VIEW" | "ACTION" | "AUTH";

/** [method, path pattern, readable description] — first match wins. */
const DESCRIPTIONS: Array<[string, RegExp, string]> = [
  ["POST", /^\/auth\/login$/, "Signed in with password"],
  ["POST", /^\/auth\/verify-otp$/, "Signed in with email code"],
  ["POST", /^\/auth\/register$/, "Created an account"],
  ["POST", /^\/auth\/password\/request$/, "Asked to reset a password"],
  ["POST", /^\/auth\/password\/reset$/, "Reset a password"],
  ["POST", /^\/auth\/mfa\/enable$/, "Set up two-factor sign-in"],
  ["POST", /^\/auth\/mfa\/verify$/, "Passed two-factor sign-in"],
  ["DELETE", /^\/auth\/sessions\/[^/]+$/, "Signed out a device"],
  ["POST", /^\/auth\/sessions\/revoke-all$/, "Signed out other devices"],
  ["POST", /^\/auth\/send-otp$/, "Requested an email code"],
  ["POST", /^\/auth\/logout$/, "Signed out"],
  ["GET", /^\/auth\/google\/callback$/, "Signed in with Google"],
  ["POST", /^\/auth\/google(\/token)?$/, "Signed in with Google (app)"],
  ["PATCH", /^\/auth\/me$/, "Updated profile"],
  ["DELETE", /^\/auth\/me$/, "Deleted their account"],
  ["POST", /^\/media\/avatar$/, "Changed profile picture"],
  ["POST", /^\/payments\/create-order$/, "Started a checkout"],
  ["POST", /^\/payments\/verify$/, "Completed a payment"],
  ["POST", /^\/payments\/kits\/[^/]+\/cancel$/, "Cancelled a kit order"],
  ["POST", /^\/consultancy\/create-order$/, "Started a consultation booking"],
  ["POST", /^\/consultancy\/verify$/, "Paid for a consultation"],
  ["POST", /^\/consultancy\/bookings\/[^/]+\/cancel$/, "Cancelled a consultation"],
  ["POST", /^\/tools\/calculate\/([^/]+)$/, "Ran the $1 calculator"],
  ["POST", /^\/courses\/my\/[^/]+\/modules\/[^/]+\/quiz$/, "Submitted a quiz"],
  ["POST", /^\/courses\/my\/[^/]+\/modules\/[^/]+\/assignment$/, "Submitted an assignment"],
  ["GET", /^\/courses\/my\/[^/]+\/modules\/[^/]+\/content$/, "Opened course content"],
  ["GET", /^\/materials\/[^/]+\/files\/[^/]+\/download$/, "Downloaded a resource"],
  ["GET", /^\/materials\/[^/]+\/files\/[^/]+\/view$/, "Previewed a resource"],
  ["PUT", /^\/cryosearch\/state$/, "Updated CryoSearch repository"],
  ["POST", /^\/cryosearch\/invite$/, "Invited a CryoSearch collaborator"],
  ["POST", /^\/lms\/create-order$/, "Started an LMS purchase"],
  ["POST", /^\/lms\/verify-payment$/, "Paid for LMS access"],
  ["POST", /^\/stock\/lab\/[^/]+\/transactions\/([^/]+)$/, "Stock $1 recorded"],
  ["POST", /^\/logbook\/bookings$/, "Booked an instrument"],
  ["POST", /^\/logbook\/notebook$/, "Saved a lab notebook entry"],
  ["PATCH", /^\/admin\/users\/[^/]+$/, "Admin: changed a user's role"],
  ["DELETE", /^\/admin\/users\/[^/]+$/, "Admin: deleted a user"],
  ["PATCH", /^\/admin\/orders\/[^/]+$/, "Admin: updated a kit order"],
  ["POST", /^\/admin\/orders\/[^/]+\/refund$/, "Admin: marked an order refunded"],
  ["PATCH", /^\/admin\/consultancy\/bookings\/[^/]+$/, "Admin: updated a consultation booking"],
  ["POST", /^\/admin\/consultancy\/bookings\/[^/]+\/refund$/, "Admin: marked a consultation refunded"],
  ["PUT", /^\/admin\/posters\/([^/]+)$/, "Admin: saved the $1 poster"],
  ["DELETE", /^\/admin\/posters\/([^/]+)$/, "Admin: reset the $1 poster"],
  ["POST", /^\/admin\/lms\/grant-access$/, "Admin: changed LMS access"],
];

const AREAS: Record<string, string> = {
  admin: "admin settings",
  auth: "account",
  budgets: "budgets",
  consultancy: "consultancy",
  courses: "courses",
  cryosearch: "CryoSearch",
  lms: "LMS",
  logbook: "lab logbook",
  media: "media",
  payments: "payments",
  stock: "stock inventory",
  tools: "tools",
};

const VERBS: Record<string, string> = { POST: "Added to", PUT: "Saved", PATCH: "Updated", DELETE: "Deleted from" };

export function describeRequest(method: string, path: string) {
  for (const [m, pattern, text] of DESCRIPTIONS) {
    if (m !== method) continue;
    const match = pattern.exec(path);
    if (match) return text.replace("$1", match[1] || "");
  }
  const [, first = "", second = ""] = path.split("/");
  const verb = VERBS[method] || method;
  if (first === "admin") {
    return `Admin: ${verb.toLowerCase()} ${AREAS[second] || second.replace(/-/g, " ") || "settings"}`;
  }
  const area = AREAS[first] || first || "site";
  return path.includes("/admin/") ? `Admin: ${verb.toLowerCase()} ${area}` : `${verb} ${area}`;
}

/** Strip anything that could be a secret from a path before it is stored. */
export function sanitizePath(path: string) {
  const clean = path.split(/[?#]/)[0] || "/";
  return clean
    .replace(/(\/invite\/)(?!accept(?:\/|$))[^/]+/g, "$1[token]")
    .replace(/\/[A-Za-z0-9_-]{32,}(?=\/|$)/g, "/[id]")
    .slice(0, 300);
}

let lastPurge = 0;

function purgeOldEvents() {
  const now = Date.now();
  if (now - lastPurge < ONE_DAY) return;
  lastPurge = now;
  prisma.activityEvent
    .deleteMany({ where: { createdAt: { lt: new Date(now - ACTIVITY_RETENTION_DAYS * ONE_DAY) } } })
    .catch(() => {});
}

/** Fire and forget: monitoring must never slow down or break a request. */
export function recordActivity(
  c: Context,
  event: {
    userId: string | null;
    visitorId?: string | null;
    type: ActivityType;
    action: string;
    method?: string;
    path: string;
    status?: number;
  }
) {
  purgeOldEvents();
  const data = {
    ...event,
    path: sanitizePath(event.path),
    ip: getClientIp(c),
    userAgent: c.req.header("user-agent")?.slice(0, 300) || null,
  };
  prisma.activityEvent.create({ data }).catch(() => {
    // The account may have just been deleted, or the user id may be stale.
    if (data.userId) {
      prisma.activityEvent.create({ data: { ...data, userId: null } }).catch(() => {});
    }
  });
}

export async function userIdFromRequest(c: Context) {
  return (await authenticate(c))?.userId ?? null;
}

/** GET requests worth recording; all other reads are covered by page views. */
const TRACKED_READS = [
  /^\/materials\/[^/]+\/files\/[^/]+\/(download|view)$/,
  /^\/courses\/my\/[^/]+\/modules\/[^/]+\/content$/,
  /^\/auth\/google\/callback$/,
];

export const activityMiddleware = createMiddleware(async (c, next) => {
  const method = c.req.method;
  const path = c.req.path;
  // Resolve before the handler runs: sign-out and account deletion clear it.
  const callerId = await userIdFromRequest(c);

  await next();

  const isRead = method === "GET" || method === "HEAD";
  if (method === "OPTIONS" || path === "/auth/refresh" || path.startsWith("/activity")) return;
  // Bookkeeping calls that would bury the real activity.
  if (path === "/auth/csrf" || path === "/auth/upload-token" || path.startsWith("/webhooks")) return;
  if (path === "/limits/chatbot" || /\/modules\/[^/]+\/progress$/.test(path)) return;
  if (isRead && !TRACKED_READS.some((pattern) => pattern.test(path))) return;

  const status = c.res.status;
  // Anonymous noise (scanners probing random URLs) is not worth storing.
  if (status === 404) return;

  const isAuth = path.startsWith("/auth/");
  let userId = callerId;

  // Sign-in responses identify the user who just authenticated.
  if (!userId && isAuth && status < 400 && c.res.headers.get("content-type")?.includes("application/json")) {
    const body = (await c.res.clone().json().catch(() => null)) as { user?: { id?: string } } | null;
    userId = body?.user?.id ?? null;
  }

  const description = describeRequest(method, path);
  recordActivity(c, {
    userId,
    type: isAuth ? "AUTH" : "ACTION",
    action: status >= 400 ? `Failed: ${description}` : description,
    method,
    path,
    status,
  });
});

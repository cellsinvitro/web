import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { currentRequest } from "./request-store.js";

/**
 * Records what administrators change, with the values before and after. It hooks
 * the database client, so new admin features are covered without extra code.
 */

/** Bookkeeping tables, and the audit trail itself. */
const IGNORED = new Set([
  "ActivityEvent", "AuditLog", "SecurityEvent", "RateLimit", "Session", "RefreshToken", "OtpCode",
  "LogbookActivity", "NotebookActivityLog", "StockActivityLog", "ToolDailyUsage", "ToolSubscriptionAudit",
]);
const WRITES = new Set(["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"]);
const SECRET = /password|secret|token|codehash|recovery|totp/i;
const MAX_TEXT = 500;
const MAX_ROWS = 25;

const RETENTION_DAYS = Number(process.env.AUDIT_RETENTION_DAYS) || 365;
let lastPurge = 0;

/** Strip secrets and keep entries small enough to store and read. */
function clean(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= 4) return "…";
  if (Array.isArray(value)) return value.slice(0, MAX_ROWS).map((entry) => clean(entry, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, SECRET.test(key) ? "[hidden]" : clean(entry, depth + 1)])
  );
}

const asJson = (value: unknown) =>
  value === null || value === undefined ? Prisma.JsonNull : (clean(value) as Prisma.InputJsonValue);

export function withAuditTrail(base: PrismaClient): PrismaClient {
  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const request = currentRequest();
          const actor = request?.auth;
          if (!actor || actor.role !== "ADMIN" || !actor.mfaVerified || IGNORED.has(model) || !WRITES.has(operation)) {
            return query(args);
          }

          const delegate = (base as unknown as Record<string, any>)[model.charAt(0).toLowerCase() + model.slice(1)];
          const where = (args as { where?: unknown }).where;
          let before: unknown = null;
          if (where && operation !== "create" && operation !== "createMany") {
            before = await (operation.endsWith("Many")
              ? delegate.findMany({ where, take: MAX_ROWS })
              : delegate.findUnique({ where })
            ).catch(() => null);
          }

          const result = await query(args);

          const row = result as { id?: unknown; count?: number; key?: unknown } | null;
          const after = operation.startsWith("delete")
            ? null
            : operation.endsWith("Many")
              ? { data: (args as { data?: unknown }).data, count: row?.count }
              : result;
          const target = (before as { id?: unknown; key?: unknown } | null) ?? row;

          await base.auditLog
            .create({
              data: {
                actorId: actor.userId,
                actorEmail: actor.email,
                action: operation,
                targetType: model,
                targetId: String(row?.id ?? target?.id ?? row?.key ?? target?.key ?? "") || null,
                before: asJson(before),
                after: asJson(after),
                ip: request.ip,
              },
            })
            .catch((error) => console.error("[audit] Failed to record change:", error));

          if (Date.now() - lastPurge > 24 * 60 * 60 * 1000) {
            lastPurge = Date.now();
            base.auditLog
              .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - RETENTION_DAYS * 86_400_000) } } })
              .catch(() => {});
          }
          return result;
        },
      },
    },
  });
  return extended as unknown as PrismaClient;
}

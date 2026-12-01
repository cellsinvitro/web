import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { authenticate } from "../lib/request-context.js";
import { getClientIp } from "../lib/rate-limit.js";
import { recordSecurityEvent } from "../lib/security-events.js";
import type { AuthVariables } from "./auth.js";

/** Administrator role required. */
export const requireAdmin = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    const auth = await authenticate(c);
    if (!auth) throw new HTTPException(401, { message: "Unauthorized" });

    if (auth.role !== "ADMIN") {
      recordSecurityEvent(c, {
        type: "ADMIN_ACCESS_DENIED",
        severity: "MEDIUM",
        message: `A non-administrator tried to use ${c.req.method} ${c.req.path.slice(0, 100)}.`,
        userId: auth.userId,
        email: auth.email,
        dedupeKey: `${auth.userId}:${getClientIp(c)}`,
      });
      throw new HTTPException(403, { message: "Forbidden" });
    }

    await next();
  }
);

import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../lib/request-context.js";
import { CodedError } from "../lib/errors.js";
import { getClientIp } from "../lib/rate-limit.js";
import { recordSecurityEvent } from "../lib/security-events.js";
import type { AuthVariables } from "./auth.js";

/** Administrator role, and a second factor passed in this session. */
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

    if (!auth.mfaVerified) {
      const user = await prisma.user.findUnique({
        where: { id: auth.userId },
        select: { totpEnabledAt: true },
      });
      throw user?.totpEnabledAt
        ? new CodedError(403, "MFA_REQUIRED", "Enter your two-factor code to use the admin area.")
        : new CodedError(403, "MFA_SETUP_REQUIRED", "Set up two-factor sign-in to use the admin area.");
    }

    await next();
  }
);

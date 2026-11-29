import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { authenticate } from "../lib/request-context.js";

export type AuthVariables = {
  user: { sub: string; email: string };
};

export const requireAuth = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    const auth = await authenticate(c);
    if (!auth) {
      throw new HTTPException(401, { message: "Unauthorized" });
    }
    c.set("user", { sub: auth.userId, email: auth.email });
    await next();
  }
);

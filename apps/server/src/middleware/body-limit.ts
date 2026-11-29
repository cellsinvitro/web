import { createMiddleware } from "hono/factory";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { authenticate, isVerifiedAdmin } from "../lib/request-context.js";

const MB = 1024 * 1024;
const DEFAULT_LIMIT = 1 * MB;

type Rule = { path: RegExp; bytes: number; admin?: boolean };

/** Routes that legitimately receive more than the default. */
const RULES: Rule[] = [
  { path: /^\/cryosearch\/state$/, bytes: 10 * MB },
  { path: /^\/logbook\/notebook$/, bytes: 5 * MB },
  { path: /^\/logbook\/notebook\/image$/, bytes: 6 * MB },
  { path: /^\/media\/avatar$/, bytes: 6 * MB },
  { path: /^\/media\/upload$/, bytes: 11 * MB, admin: true },
  // Course videos (up to 500 MB each).
  { path: /^\/admin\/courses\/[^/]+\/modules(\/[^/]+)?$/, bytes: 520 * MB, admin: true },
  { path: /^\/admin\/courses(\/[^/]+)?(\/modules\/[^/]+\/quiz-import)?$/, bytes: 20 * MB, admin: true },
  { path: /^\/admin\/materials(\/.*)?$/, bytes: 120 * MB, admin: true },
  { path: /^\/admin\/(kits|kit-modules|consultancy|lms|posters)(\/.*)?$/, bytes: 20 * MB, admin: true },
];

const limiters = new Map<number, ReturnType<typeof bodyLimit>>();

function limiter(bytes: number) {
  let middleware = limiters.get(bytes);
  if (!middleware) {
    middleware = bodyLimit({
      maxSize: bytes,
      onError: () => {
        throw new HTTPException(413, { message: "The request is too large" });
      },
    });
    limiters.set(bytes, middleware);
  }
  return middleware;
}

export const requestSizeLimit = createMiddleware(async (c, next) => {
  const rule = RULES.find((entry) => entry.path.test(c.req.path));
  let bytes = rule?.bytes ?? DEFAULT_LIMIT;
  // Large admin allowances are only for signed-in, verified administrators.
  if (rule?.admin && !isVerifiedAdmin(await authenticate(c))) bytes = DEFAULT_LIMIT;
  return limiter(bytes)(c, next);
});

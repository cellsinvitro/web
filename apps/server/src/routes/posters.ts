import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { findPosterDefinition, getPoster, listPosters, savePoster } from "../lib/posters.js";
import { storeLmsBannerImage } from "../lib/lms-master.js";

// ─── Public ──────────────────────────────────────────────────────────────────

export const posterRoutes = new Hono();

posterRoutes.get("/:key", async (c) => {
  const poster = await getPoster(c.req.param("key"));
  if (!poster) throw new HTTPException(404, { message: "Poster not found" });
  return c.json({ poster });
});

// ─── Admin ───────────────────────────────────────────────────────────────────

export const adminPosterRoutes = new Hono<{ Variables: AuthVariables }>();
adminPosterRoutes.use("*", requireAuth, requireAdmin);

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "poster.jpg",
  "image/png": "poster.png",
  "image/webp": "poster.webp",
  "image/gif": "poster.gif",
};
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

adminPosterRoutes.get("/", async (c) => c.json({ posters: await listPosters() }));

adminPosterRoutes.put("/:key", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    throw new HTTPException(400, { message: "Invalid poster" });
  }
  const poster = await savePoster(c.req.param("key"), body);
  if (!poster) throw new HTTPException(404, { message: "Poster not found" });
  return c.json({ poster });
});

// Restore the built-in text and style.
adminPosterRoutes.delete("/:key", async (c) => {
  const key = c.req.param("key");
  if (!findPosterDefinition(key)) throw new HTTPException(404, { message: "Poster not found" });
  await prisma.servicePoster.deleteMany({ where: { key } });
  return c.json({ poster: await getPoster(key) });
});

adminPosterRoutes.post("/image", async (c) => {
  const formData = await c.req.formData().catch(() => null);
  const file = formData?.get("image");
  if (!(file instanceof File)) throw new HTTPException(400, { message: "An image file is required" });
  // The stored extension comes from the validated type, not the uploaded name.
  const safeName = IMAGE_TYPES[file.type];
  if (!safeName) throw new HTTPException(415, { message: "Only JPEG, PNG, WEBP and GIF images are allowed" });
  if (file.size > MAX_IMAGE_SIZE) throw new HTTPException(413, { message: "Image must be under 10 MB" });

  const url = await storeLmsBannerImage(safeName, file.type, Buffer.from(await file.arrayBuffer()));
  return c.json({ url });
});

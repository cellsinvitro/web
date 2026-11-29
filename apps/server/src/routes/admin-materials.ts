import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { prisma } from "../lib/prisma.js";
import {
  collectUploadedFiles,
  deleteStoredStudyMaterial,
  getResourceLibrarySetting,
  storeStudyMaterialFile,
  studyMaterialInclude,
  toPublicStudyMaterial,
  updateResourceLibrarySetting,
  validateUploadedFile,
} from "../lib/study-materials.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";

export const adminMaterialsRoutes = new Hono<{ Variables: AuthVariables }>();

adminMaterialsRoutes.use("*", requireAuth, requireAdmin);

function parseOriginalPrice(value: unknown, price: number) {
  if (value === undefined || String(value).trim() === "") return null;
  const originalPrice = Math.max(0, Math.floor(Number(value) || 0));
  if (originalPrice < price) throw new HTTPException(400, { message: "Original price must be at least the payable price" });
  return originalPrice === price ? null : originalPrice;
}

adminMaterialsRoutes.get("/settings", async (c) => {
  const setting = await getResourceLibrarySetting();
  return c.json({ setting });
});

adminMaterialsRoutes.put("/settings", async (c) => {
  const { price, originalPrice } = await c.req.json<{ price: number; originalPrice?: number }>();
  const parsedPrice = Math.max(0, Math.floor(Number(price) || 0));
  const parsedOriginalPrice = parseOriginalPrice(originalPrice, parsedPrice);
  const setting = await updateResourceLibrarySetting(parsedPrice, parsedOriginalPrice);
  return c.json({ setting });
});

adminMaterialsRoutes.get("/", async (c) => {
  const materials = await prisma.studyMaterial.findMany({
    orderBy: { createdAt: "desc" },
    include: studyMaterialInclude,
  });

  return c.json({
    materials: materials.map((m) => toPublicStudyMaterial(m)),
  });
});

adminMaterialsRoutes.post("/", async (c) => {
  const body = await c.req.parseBody();
  const title = String(body.title ?? "").trim();
  const description = String(body.description ?? "").trim() || null;
  const category = String(body.category ?? "").trim() || null;
  const price = Math.max(0, Math.floor(Number(body.price) || 0));
  const originalPrice = parseOriginalPrice(body.originalPrice, price);
  const uploadedFiles = collectUploadedFiles(body);

  if (!title) {
    throw new HTTPException(400, { message: "Title is required" });
  }

  if (uploadedFiles.length === 0) {
    throw new HTTPException(400, { message: "At least one file is required" });
  }

  for (const file of uploadedFiles) {
    const validationError = validateUploadedFile(file);
    if (validationError) {
      throw new HTTPException(400, { message: validationError });
    }
  }

  const storedFiles: Array<{
    fileName: string;
    mimeType: string;
    fileSize: number;
    storageKey: string;
  }> = [];
  const storedKeys: string[] = [];

  try {
    for (const file of uploadedFiles) {
      const fileBuffer = Buffer.from(await file.arrayBuffer());
      const storageKey = await storeStudyMaterialFile(
        file.name,
        file.type,
        fileBuffer
      );
      storedKeys.push(storageKey);
      storedFiles.push({
        fileName: file.name,
        mimeType: file.type,
        fileSize: file.size,
        storageKey,
      });
    }
  } catch (error) {
    for (const storageKey of storedKeys) {
      await deleteStoredStudyMaterial(storageKey);
    }
    if (error instanceof HTTPException) throw error;
    const message =
      error instanceof Error ? error.message : "Failed to store uploaded files";
    throw new HTTPException(500, { message });
  }

  try {
    const material = await prisma.studyMaterial.create({
      data: {
        title,
        description,
        category,
        price,
        originalPrice,
        files: {
          create: storedFiles,
        },
      },
      include: studyMaterialInclude,
    });

    return c.json({ material: toPublicStudyMaterial(material) }, 201);
  } catch (error) {
    for (const storageKey of storedKeys) {
      await deleteStoredStudyMaterial(storageKey);
    }
    throw error;
  }
});

adminMaterialsRoutes.patch("/:id", async (c) => {
  const materialId = c.req.param("id");
  const body = await c.req.parseBody();
  const title = body.title !== undefined ? String(body.title).trim() : undefined;
  const description =
    body.description !== undefined
      ? String(body.description).trim() || null
      : undefined;
  const category =
    body.category !== undefined
      ? String(body.category).trim() || null
      : undefined;
  const price =
    body.price !== undefined
      ? Math.max(0, Math.floor(Number(body.price) || 0))
      : undefined;
  const originalPrice = body.originalPrice !== undefined || price !== undefined
    ? parseOriginalPrice(body.originalPrice, price ?? 0)
    : undefined;

  if (title !== undefined && !title) {
    throw new HTTPException(400, { message: "Title cannot be empty" });
  }

  const existing = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
  });

  if (!existing) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  const material = await prisma.studyMaterial.update({
    where: { id: materialId },
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(price !== undefined ? { price } : {}),
      ...(originalPrice !== undefined ? { originalPrice } : {}),
    },
    include: studyMaterialInclude,
  });

  return c.json({ material: toPublicStudyMaterial(material) });
});

adminMaterialsRoutes.post("/:id/files", async (c) => {
  const materialId = c.req.param("id");
  const body = await c.req.parseBody();
  const uploadedFiles = collectUploadedFiles(body);

  if (uploadedFiles.length === 0) {
    throw new HTTPException(400, { message: "At least one file is required" });
  }

  for (const file of uploadedFiles) {
    const validationError = validateUploadedFile(file);
    if (validationError) {
      throw new HTTPException(400, { message: validationError });
    }
  }

  const existing = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
  });

  if (!existing) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  const storedKeys: string[] = [];
  const createdFileIds: string[] = [];

  try {
    for (const file of uploadedFiles) {
      const fileBuffer = Buffer.from(await file.arrayBuffer());
      const storageKey = await storeStudyMaterialFile(
        file.name,
        file.type,
        fileBuffer
      );
      storedKeys.push(storageKey);

      const created = await prisma.studyMaterialFile.create({
        data: {
          materialId,
          fileName: file.name,
          mimeType: file.type,
          fileSize: file.size,
          storageKey,
        },
      });
      createdFileIds.push(created.id);
    }
  } catch (error) {
    for (const fileId of createdFileIds) {
      await prisma.studyMaterialFile.delete({ where: { id: fileId } });
    }
    for (const storageKey of storedKeys) {
      await deleteStoredStudyMaterial(storageKey);
    }
    if (error instanceof HTTPException) throw error;
    const message =
      error instanceof Error ? error.message : "Failed to store uploaded files";
    throw new HTTPException(500, { message });
  }

  const material = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
    include: studyMaterialInclude,
  });

  if (!material) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  return c.json({ material: toPublicStudyMaterial(material) });
});

adminMaterialsRoutes.delete("/:id/files/:fileId", async (c) => {
  const materialId = c.req.param("id");
  const fileId = c.req.param("fileId");

  const file = await prisma.studyMaterialFile.findFirst({
    where: { id: fileId, materialId },
  });

  if (!file) {
    throw new HTTPException(404, { message: "Resource file not found" });
  }

  const remainingCount = await prisma.studyMaterialFile.count({
    where: { materialId },
  });

  if (remainingCount <= 1) {
    throw new HTTPException(400, {
      message: "A resource must contain at least one file",
    });
  }

  await prisma.studyMaterialFile.delete({ where: { id: fileId } });
  await deleteStoredStudyMaterial(file.storageKey);

  const material = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
    include: studyMaterialInclude,
  });

  if (!material) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  return c.json({ material: toPublicStudyMaterial(material) });
});

adminMaterialsRoutes.patch("/:id/files/:fileId", async (c) => {
  const materialId = c.req.param("id");
  const fileId = c.req.param("fileId");
  const { price } = await c.req.json<{ price: number }>();
  const parsedPrice = Math.max(0, Math.floor(Number(price) || 0));

  const file = await prisma.studyMaterialFile.findFirst({
    where: { id: fileId, materialId },
  });

  if (!file) {
    throw new HTTPException(404, { message: "Resource file not found" });
  }

  await prisma.studyMaterialFile.update({
    where: { id: fileId },
    data: { price: parsedPrice },
  });

  const material = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
    include: studyMaterialInclude,
  });

  if (!material) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  return c.json({ material: toPublicStudyMaterial(material) });
});

adminMaterialsRoutes.delete("/:id", async (c) => {
  const materialId = c.req.param("id");

  const material = await prisma.studyMaterial.findUnique({
    where: { id: materialId },
    include: studyMaterialInclude,
  });

  if (!material) {
    throw new HTTPException(404, { message: "Resource not found" });
  }

  await prisma.studyMaterial.delete({ where: { id: materialId } });

  for (const file of material.files) {
    await deleteStoredStudyMaterial(file.storageKey);
  }

  return c.json({ success: true });
});

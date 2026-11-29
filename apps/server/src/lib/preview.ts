import { inflateSync } from "node:zlib";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  type PDFContext,
  type PDFObject,
  type PDFPage,
} from "pdf-lib";
import { getCloudinaryPublicId, getCloudinaryPreviewUrl, isCloudinaryStorageKey } from "./cloudinary.js";

/**
 * What someone who has not paid may see of a resource file: the first page of a
 * PDF, or a small blurred copy of an image. The original is never sent.
 */

/** Page entries that can point at other pages or hold their own copies of them. */
const PAGE_KEYS_TO_DROP = ["Annots", "B", "AA", "Thumb", "Metadata", "PieceInfo", "StructParents", "Group"];

function streamText(context: PDFContext, object: PDFObject | undefined): string | null {
  const resolved = object instanceof PDFRef ? context.lookup(object) : object;
  if (resolved instanceof PDFArray) {
    const parts = resolved.asArray().map((entry) => streamText(context, entry));
    return parts.some((part) => part === null) ? null : parts.join("\n");
  }
  if (!(resolved instanceof PDFRawStream)) return null;
  const filter = resolved.dict.get(PDFName.of("Filter"));
  const bytes = Buffer.from(resolved.contents);
  if (!filter) return bytes.toString("latin1");
  const names = filter instanceof PDFArray ? filter.asArray().map(String) : [String(filter)];
  if (names.length !== 1 || names[0] !== "/FlateDecode") return null;
  try {
    return inflateSync(bytes).toString("latin1");
  } catch {
    return null;
  }
}

/**
 * Many PDFs (scans especially) list the images of every page in one shared
 * resource list. Copying page 1 would then carry the other pages along, so keep
 * only the images and forms that page 1 actually draws.
 */
function pruneUnusedXObjects(page: PDFPage) {
  const context = page.doc.context;
  const resources = page.node.Resources();
  if (!resources) return;
  const xObjects = resources.lookup(PDFName.of("XObject"));
  if (!(xObjects instanceof PDFDict)) return;

  const content = streamText(context, page.node.get(PDFName.of("Contents")));
  if (content === null) throw new Error("Page content cannot be inspected");
  const used = new Set(
    [...content.matchAll(/\/([^\s/<>[\]()]+)\s+Do(?![A-Za-z])/g)].map((match) => `/${match[1]}`)
  );

  const kept = context.obj({}) as PDFDict;
  for (const [name, value] of xObjects.entries()) {
    if (used.has(name.toString())) kept.set(name, value);
  }
  const ownResources = context.obj({}) as PDFDict;
  for (const [name, value] of resources.entries()) ownResources.set(name, value);
  ownResources.set(PDFName.of("XObject"), kept);
  page.node.set(PDFName.of("Resources"), ownResources);
}

export async function firstPagePreview(data: Buffer) {
  const source = await PDFDocument.load(data, { updateMetadata: false });
  const page = source.getPage(0);
  for (const key of PAGE_KEYS_TO_DROP) page.node.delete(PDFName.of(key));
  pruneUnusedXObjects(page);

  const preview = await PDFDocument.create();
  const [copy] = await preview.copyPages(source, [0]);
  preview.addPage(copy!);
  return Buffer.from(await preview.save());
}

/** Returns null when no safe preview can be made; the file then stays locked. */
export async function buildLockedPreview(file: { mimeType: string; storageKey: string }, data: () => Promise<Buffer>) {
  try {
    if (file.mimeType === "application/pdf") {
      return { body: await firstPagePreview(await data()), contentType: "application/pdf" };
    }
    if (file.mimeType.startsWith("image/") && isCloudinaryStorageKey(file.storageKey)) {
      const response = await fetch(getCloudinaryPreviewUrl(getCloudinaryPublicId(file.storageKey)));
      if (!response.ok) return null;
      return {
        body: Buffer.from(await response.arrayBuffer()),
        contentType: response.headers.get("content-type") || "image/jpeg",
      };
    }
  } catch (error) {
    // Encrypted or unusual files simply have no preview.
    console.warn("[preview] Could not build a preview:", error instanceof Error ? error.message : error);
  }
  return null;
}

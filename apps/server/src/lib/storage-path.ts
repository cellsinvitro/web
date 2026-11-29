import path from "node:path";

/**
 * Join an upload directory and a storage key, refusing anything that is not a
 * plain file name. Some keys arrive in URLs, so "../../.env" must never resolve.
 */
export function storagePath(directory: string, storageKey: string) {
  if (!storageKey || storageKey === "." || storageKey === ".." || /[/\\\0]/.test(storageKey)) {
    throw new Error("Invalid storage key");
  }
  return path.join(directory, storageKey);
}

const IMAGE_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

/**
 * Content type for a publicly served image, or null for anything else. The same
 * folder holds paid documents, which the image routes must never hand out.
 */
export function publicImageType(storageKey: string) {
  const extension = storageKey.split(".").pop()?.toLowerCase() || "";
  return Object.hasOwn(IMAGE_TYPES, extension) ? IMAGE_TYPES[extension]! : null;
}

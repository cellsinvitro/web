import { connect } from "node:net";
import { HTTPException } from "hono/http-exception";
import { currentRequest } from "./request-store.js";
import { recordSecurityEvent } from "./security-events.js";

/**
 * Uploads are judged by their contents, not by the type the browser claims, and
 * are virus-scanned when a ClamAV service is configured (CLAMAV_HOST).
 */

const ascii = (data: Buffer, start: number, text: string) =>
  data.length >= start + text.length && data.toString("latin1", start, start + text.length) === text;

const hex = (data: Buffer, signature: string) => data.subarray(0, signature.length / 2).toString("hex") === signature;

const zip = (data: Buffer) => hex(data, "504b0304");
const ole = (data: Buffer) => hex(data, "d0cf11e0a1b11ae1");

const SIGNATURES: Record<string, (data: Buffer) => boolean> = {
  "image/jpeg": (d) => hex(d, "ffd8ff"),
  "image/png": (d) => hex(d, "89504e470d0a1a0a"),
  "image/gif": (d) => ascii(d, 0, "GIF87a") || ascii(d, 0, "GIF89a"),
  "image/webp": (d) => ascii(d, 0, "RIFF") && ascii(d, 8, "WEBP"),
  "application/pdf": (d) => d.subarray(0, 1024).includes("%PDF-"),
  "video/mp4": (d) => ascii(d, 4, "ftyp"),
  "video/quicktime": (d) => ascii(d, 4, "ftyp") || ascii(d, 4, "moov") || ascii(d, 4, "mdat"),
  "video/webm": (d) => hex(d, "1a45dfa3"),
  "application/vnd.ms-powerpoint": ole,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": zip,
};

export const IMAGE_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

function reject(message: string, status: 415 | 422 | 503 = 415): never {
  throw new HTTPException(status, { message });
}

async function scanForMalware(data: Buffer) {
  const host = process.env.CLAMAV_HOST?.trim();
  if (!host) return;
  const port = Number(process.env.CLAMAV_PORT) || 3310;

  const reply = await new Promise<string>((resolve, fail) => {
    const socket = connect({ host, port });
    let output = "";
    socket.setTimeout(60_000, () => socket.destroy(new Error("Virus scan timed out")));
    socket.on("error", fail);
    socket.on("data", (chunk) => (output += chunk.toString()));
    socket.on("end", () => resolve(output));
    socket.on("connect", () => {
      // clamd INSTREAM: length-prefixed chunks, ended by a zero length.
      socket.write("zINSTREAM\0");
      const size = 64 * 1024;
      for (let offset = 0; offset < data.length; offset += size) {
        const chunk = data.subarray(offset, offset + size);
        const length = Buffer.alloc(4);
        length.writeUInt32BE(chunk.length);
        socket.write(length);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  }).catch((error) => {
    console.error("[upload] Virus scanner unavailable:", error);
    reject("Uploads are unavailable because the virus scanner cannot be reached.", 503);
  });

  if (/FOUND/.test(reply)) {
    const actor = currentRequest()?.auth;
    recordSecurityEvent(null, {
      type: "MALWARE_UPLOAD",
      severity: "HIGH",
      message: `An upload was rejected as malware (${reply.replace(/\0/g, "").trim().slice(0, 120)}).`,
      userId: actor?.userId,
      email: actor?.email,
    });
    reject("This file was rejected by the virus scanner.", 422);
  }
  if (!/OK/.test(reply)) reject("The file could not be virus-scanned.", 503);
}

/** Throw unless the bytes really are one of the allowed types. Returns that type. */
export async function assertSafeUpload(data: Buffer, allowed: string[]) {
  const type = allowed.find((candidate) => SIGNATURES[candidate]?.(data));
  if (!type) reject("The file's contents do not match an allowed file type.");

  if (type === "application/pdf") {
    // Catches openly declared scripts and launchers; the scanner covers the rest.
    const text = data.toString("latin1");
    if (/\/(JavaScript|Launch)\b/.test(text)) {
      reject("PDF files containing scripts or launch actions are not allowed.");
    }
  }
  await scanForMalware(data);
  return type;
}

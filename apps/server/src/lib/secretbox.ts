import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encrypts secrets before they are stored (AES-256-GCM). Set MFA_ENCRYPTION_KEY
 * so that rotating the sign-in secrets does not invalidate two-factor setups.
 */
function key() {
  const material = process.env.MFA_ENCRYPTION_KEY || process.env.JWT_REFRESH_SECRET;
  if (!material) throw new Error("MFA_ENCRYPTION_KEY is not configured");
  return createHash("sha256").update(`mfa:${material}`).digest();
}

export function seal(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}

export function open(sealed: string) {
  const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv!);
  decipher.setAuthTag(tag!);
  return Buffer.concat([decipher.update(data!), decipher.final()]).toString("utf8");
}

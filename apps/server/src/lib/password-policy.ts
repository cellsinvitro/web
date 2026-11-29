import { HTTPException } from "hono/http-exception";

export const MIN_PASSWORD_LENGTH = 10;

const COMMON = new Set(
  [
    "password", "passw0rd", "123456789", "1234567890", "12345678910", "qwertyuiop", "qwerty123",
    "password1", "password12", "password123", "password1234", "welcome123", "admin12345",
    "iloveyou123", "abc1234567", "1q2w3e4r5t", "letmein123", "monkey12345", "sunshine123",
    "football123", "cellsinvitro", "cellsinvitro1", "cellsinvitro123", "india12345",
  ].map((value) => value.toLowerCase())
);

/** Rules for new passwords. Existing passwords keep working at sign-in. */
export function assertStrongPassword(password: string, email: string) {
  const fail = (message: string) => {
    throw new HTTPException(400, { message });
  };
  if (password.length < MIN_PASSWORD_LENGTH) {
    fail(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  // bcrypt ignores everything after 72 bytes.
  if (Buffer.byteLength(password, "utf8") > 72) fail("Password must be 72 characters or fewer");
  if (!/\p{L}/u.test(password) || !/[^\p{L}]/u.test(password)) {
    fail("Password must include letters and at least one number or symbol");
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) fail("That password is too common. Choose another.");
  const name = email.split("@")[0]?.toLowerCase() || "";
  if (name.length >= 4 && lower.includes(name)) fail("Password must not contain your email name");
}

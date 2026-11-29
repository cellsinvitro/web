/**
 * Encrypted database backup and restore drill.
 *
 *   npm run db:backup
 *       Dumps DIRECT_URL (or DATABASE_URL) to backups/<time>.dump.enc
 *   npm run db:restore -- backups/<file>.dump.enc
 *       Restores into RESTORE_DATABASE_URL, which must be a different, empty
 *       database. Do this regularly: an untested backup is not a backup.
 *
 * Needs BACKUP_PASSPHRASE (16+ characters) and the PostgreSQL tools; set PG_BIN
 * if they are not on your PATH. Keep copies somewhere other than this machine.
 */
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, mkdir, mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("CIV1");
const HEADER = MAGIC.length + 16 + 12;
const TAG = 16;

function fail(message) {
  console.error(message);
  process.exit(1);
}

const passphrase = process.env.BACKUP_PASSPHRASE || "";
if (passphrase.length < 16) fail("Set BACKUP_PASSPHRASE to at least 16 characters.");

const tool = (name) => (process.env.PG_BIN ? path.join(process.env.PG_BIN, name) : name);

/** Pass the connection through the environment so it never appears in process lists. */
function connectionEnv(url) {
  const parsed = new URL(url);
  return {
    ...process.env,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || "5432",
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
    ...(parsed.searchParams.get("sslmode") ? { PGSSLMODE: parsed.searchParams.get("sslmode") } : {}),
  };
}

function finished(child, name) {
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${name} exited with ${code}`))));
  });
}

async function backup() {
  const source = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!source) fail("DATABASE_URL is not set.");

  await mkdir("backups", { recursive: true });
  const file = path.join("backups", `civ-${new Date().toISOString().replace(/[:.]/g, "-")}.dump.enc`);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), iv);

  const output = createWriteStream(file, { mode: 0o600 });
  output.write(Buffer.concat([MAGIC, salt, iv]));
  const child = spawn(tool("pg_dump"), ["--format=custom", "--no-owner"], {
    env: connectionEnv(source),
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await Promise.all([pipeline(child.stdout, cipher, output), finished(child, "pg_dump")]);
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
  await appendFile(file, cipher.getAuthTag());
  console.log(`Backup written to ${file} (${(await stat(file)).size} bytes)`);
}

async function restore(file) {
  const target = process.env.RESTORE_DATABASE_URL;
  if (!file || !target) fail("Give a backup file and set RESTORE_DATABASE_URL.");
  const live = [process.env.DATABASE_URL, process.env.DIRECT_URL].filter(Boolean);
  const identity = (url) => `${new URL(url).hostname.replace("-pooler", "")}${new URL(url).pathname}`;
  if (live.some((url) => identity(url) === identity(target))) {
    fail("Refusing to restore over the database in DATABASE_URL.");
  }

  const size = (await stat(file)).size;
  const handle = await open(file, "r");
  const header = Buffer.alloc(HEADER);
  const tag = Buffer.alloc(TAG);
  await handle.read(header, 0, HEADER, 0);
  await handle.read(tag, 0, TAG, size - TAG);
  await handle.close();
  if (!header.subarray(0, 4).equals(MAGIC)) fail("This is not a CellsInVitro backup file.");

  const key = scryptSync(passphrase, header.subarray(4, 20), 32);
  const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(20, HEADER));
  decipher.setAuthTag(tag);

  // Decrypt completely, so tampering is detected before anything is restored.
  const folder = await mkdtemp(path.join(tmpdir(), "civ-restore-"));
  const plain = path.join(folder, "dump");
  try {
    await pipeline(
      createReadStream(file, { start: HEADER, end: size - TAG - 1 }),
      decipher,
      createWriteStream(plain, { mode: 0o600 })
    ).catch(() => fail("Wrong passphrase, or the backup is damaged."));
    const env = connectionEnv(target);
    const child = spawn(tool("pg_restore"), ["--no-owner", "--exit-on-error", `--dbname=${env.PGDATABASE}`, plain], {
      env,
      stdio: "inherit",
    });
    await finished(child, "pg_restore");
    console.log("Restore completed. Check the data, then delete that database.");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const [command, file] = process.argv.slice(2);
if (command === "backup") await backup();
else if (command === "restore") await restore(file);
else fail("Usage: backup-database.mjs backup | restore <file>");

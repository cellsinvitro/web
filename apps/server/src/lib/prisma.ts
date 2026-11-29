import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { withAuditTrail } from "./audit.js";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,                      // Neon recommends keeping this small
  idleTimeoutMillis: 10_000,   // release idle connections after 10s (before Neon kills them)
  connectionTimeoutMillis: 5_000, // fail fast if a new connection can't be acquired
});
const adapter = new PrismaPg(pool);

export const prisma = withAuditTrail(new PrismaClient({ adapter }));

export async function disconnectPrisma() {
  await prisma.$disconnect();
  await pool.end();
}

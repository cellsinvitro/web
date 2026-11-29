import { AsyncLocalStorage } from "node:async_hooks";
import type { UserRole } from "../generated/prisma/client.js";

/**
 * Per-request context. Kept free of database imports because the database
 * client itself reads it (for the admin audit trail).
 */

/** Who is making the current request. */
export type RequestAuth = {
  userId: string;
  email: string;
  role: UserRole;
  sessionId: string;
  mfaVerified: boolean;
};

export type RequestStore = { auth: RequestAuth | null; ip: string | null };

export const requestStorage = new AsyncLocalStorage<RequestStore>();

export function currentRequest() {
  return requestStorage.getStore() ?? null;
}

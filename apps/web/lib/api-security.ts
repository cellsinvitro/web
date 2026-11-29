import { apiFetch } from "./api";

// ─── Password reset ──────────────────────────────────────────────────────────

export function requestPasswordReset(email: string) {
  return apiFetch<{ success: boolean; message: string }>("/auth/password/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPassword(input: { email: string; code: string; password: string }) {
  return apiFetch<{ success: boolean }>("/auth/password/reset", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ─── Devices ─────────────────────────────────────────────────────────────────

export type DeviceSession = {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
};

export async function fetchSessions() {
  const data = await apiFetch<{ sessions: DeviceSession[] }>("/auth/sessions");
  return data.sessions;
}

export function revokeSession(id: string) {
  return apiFetch<{ success: boolean }>(`/auth/sessions/${id}`, { method: "DELETE" });
}

export function revokeOtherSessions() {
  return apiFetch<{ success: boolean }>("/auth/sessions/revoke-all", {
    method: "POST",
    body: JSON.stringify({ keepCurrent: true }),
  });
}

// ─── Two-factor sign-in ──────────────────────────────────────────────────────

export type MfaStatus = {
  required: boolean;
  enrolled: boolean;
  verified: boolean;
  recoveryCodesLeft: number;
};

export function fetchMfaStatus() {
  return apiFetch<MfaStatus>("/auth/mfa/status");
}

export function startMfaSetup() {
  return apiFetch<{ secret: string; otpauthUrl: string; qrDataUrl: string }>("/auth/mfa/setup", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function enableMfa(code: string) {
  return apiFetch<{ recoveryCodes: string[] }>("/auth/mfa/enable", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function verifyMfa(code: string) {
  return apiFetch<{ success: boolean }>("/auth/mfa/verify", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function resetUserMfa(userId: string) {
  return apiFetch<{ success: boolean }>(`/admin/users/${userId}/mfa/reset`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// ─── Alerts and admin changes ────────────────────────────────────────────────

export type SecurityEvent = {
  id: string;
  type: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  message: string;
  email: string | null;
  ip: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
};

export type AuditEntry = {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
};

type Pagination = { page: number; total: number; totalPages: number };

export function fetchSecurityEvents(page: number, openOnly: boolean) {
  return apiFetch<{ events: SecurityEvent[]; open: { total: number; high: number }; pagination: Pagination }>(
    `/admin/security/events?page=${page}&open=${openOnly}`
  );
}

export function acknowledgeSecurityEvent(id: string) {
  return apiFetch<{ success: boolean }>(`/admin/security/events/${id}/acknowledge`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchAuditLog(page: number, search: string) {
  return apiFetch<{ entries: AuditEntry[]; pagination: Pagination }>(
    `/admin/security/audit?page=${page}&search=${encodeURIComponent(search)}`
  );
}

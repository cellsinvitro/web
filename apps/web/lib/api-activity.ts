import { apiFetch } from "./api";

export type ActivityType = "PAGE_VIEW" | "ACTION" | "AUTH";

export type ActivityUser = { id: string; name: string | null; email: string; role: string };

export type ActivityEvent = {
  id: string;
  userId: string | null;
  visitorId: string | null;
  type: ActivityType;
  action: string;
  method: string | null;
  path: string;
  status: number | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  user: ActivityUser | null;
};

export type ActivitySummary = {
  retentionDays: number;
  last24Hours: { pageViews: number; actions: number; failed: number; signedInUsers: number };
  topPages: Array<{ path: string; views: number }>;
  online: Array<{
    key: string;
    user: ActivityUser | null;
    visitorId: string | null;
    currentPage: string | null;
    lastAction: string;
    lastPath: string;
    lastSeenAt: string;
  }>;
};

export type ActivityFilters = {
  page?: number;
  userId?: string;
  visitorId?: string;
  type?: ActivityType | "";
  search?: string;
  from?: string;
  to?: string;
};

export async function fetchActivity(filters: ActivityFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, String(value));
  }
  const query = params.toString();
  return apiFetch<{
    events: ActivityEvent[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/admin/activity${query ? `?${query}` : ""}`);
}

export async function fetchActivitySummary() {
  return apiFetch<ActivitySummary>("/admin/activity/summary");
}

export async function reportPageView(path: string, visitorId: string) {
  return apiFetch<{ ok: boolean }>(
    "/activity/page",
    { method: "POST", body: JSON.stringify({ path, visitorId }), keepalive: true },
    false
  );
}

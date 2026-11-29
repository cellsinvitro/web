"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  fetchActivity,
  fetchActivitySummary,
  type ActivityEvent,
  type ActivityFilters,
  type ActivitySummary,
  type ActivityType,
  type ActivityUser,
} from "@/lib/api-activity";
import { AdminSpinner } from "@/components/AdminLoader";
import SecurityAlerts from "@/components/admin/SecurityAlerts";
import AdminAuditLog from "@/components/admin/AdminAuditLog";

const REFRESH_MS = 15_000;
const TYPE_LABELS: Record<ActivityType, string> = { PAGE_VIEW: "Page view", ACTION: "Action", AUTH: "Account" };
const TYPE_STYLES: Record<ActivityType, string> = {
  PAGE_VIEW: "bg-slate-100 text-slate-600",
  ACTION: "bg-blue-50 text-blue-700",
  AUTH: "bg-violet-50 text-violet-700",
};
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-950";

function timeLabel(value: string) {
  return new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function personLabel(user: ActivityUser | null, visitorId: string | null) {
  if (user) return user.name || user.email;
  return visitorId ? `Visitor ${visitorId.slice(0, 6)}` : "Not signed in";
}

/** Short, readable browser and device name from a user agent string. */
function deviceLabel(userAgent: string | null) {
  if (!userAgent) return "";
  const browser = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "App";
  const system = /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Windows/.test(userAgent) ? "Windows" : /Mac OS/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "";
  return system ? `${browser} · ${system}` : browser;
}

export default function AdminMonitoringPage() {
  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [filters, setFilters] = useState<ActivityFilters>({ page: 1 });
  const [selectedPerson, setSelectedPerson] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [summaryData, activity] = await Promise.all([fetchActivitySummary(), fetchActivity(filters)]);
      setSummary(summaryData);
      setEvents(activity.events);
      setTotal(activity.pagination.total);
      setTotalPages(activity.pagination.totalPages);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load activity");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    // Live refresh only makes sense on the first page of results.
    if (!live || (filters.page ?? 1) !== 1) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [live, filters.page, load]);

  const update = (patch: ActivityFilters) => setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));

  const followPerson = (user: ActivityUser | null, visitorId: string | null) => {
    setSelectedPerson(personLabel(user, visitorId));
    update(user ? { userId: user.id, visitorId: undefined } : { visitorId: visitorId ?? undefined, userId: undefined });
  };

  const clearFilters = () => {
    setSelectedPerson(null);
    setSearch("");
    setFilters({ page: 1 });
  };

  if (loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <AdminSpinner size={36} />
        <span className="text-xs text-slate-400">Loading activity…</span>
      </div>
    );
  }

  const stats = summary
    ? [
        { label: "Online now", value: summary.online.length },
        { label: "Signed-in users (24h)", value: summary.last24Hours.signedInUsers },
        { label: "Page views (24h)", value: summary.last24Hours.pageViews },
        { label: "Actions (24h)", value: summary.last24Hours.actions },
        { label: "Failed requests (24h)", value: summary.last24Hours.failed },
      ]
    : [];

  return (
    <div className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Security &amp; usage</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">User monitoring</h1>
          <p className="mt-1 text-sm text-slate-500">
            Who is doing what on the website. Records are kept for {summary?.retentionDays ?? 90} days.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />
            Auto refresh
          </label>
          <button type="button" onClick={() => void load()} className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white">
            Refresh
          </button>
        </div>
      </div>

      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p> : null}

      <div className="mt-6">
        <SecurityAlerts />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500">{stat.label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-950">{stat.value.toLocaleString("en-IN")}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-950">Active in the last 5 minutes</h2>
          {summary?.online.length ? (
            <ul className="mt-3 max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {summary.online.map((person) => (
                <li key={person.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <button type="button" onClick={() => followPerson(person.user, person.visitorId)} className="min-w-0 text-left">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 hover:underline">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      <span className="truncate">{personLabel(person.user, person.visitorId)}</span>
                    </span>
                    {person.user ? <span className="block truncate text-xs text-slate-500">{person.user.email}</span> : null}
                  </button>
                  <div className="min-w-0 text-right text-xs text-slate-500">
                    <p className="truncate font-mono text-slate-700">{person.currentPage || person.lastPath}</p>
                    <p>{person.lastAction} · {timeLabel(person.lastSeenAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500">Nobody has been active in the last 5 minutes.</p>
          )}
        </section>

        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-950">Top pages (24h)</h2>
          {summary?.topPages.length ? (
            <ul className="mt-3 space-y-2">
              {summary.topPages.map((page) => (
                <li key={page.path} className="flex items-center justify-between gap-3 text-sm">
                  <button type="button" onClick={() => { setSearch(page.path); update({ search: page.path }); }} className="truncate font-mono text-xs text-slate-700 hover:underline">
                    {page.path}
                  </button>
                  <span className="font-semibold text-slate-950">{page.views}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500">No page views yet.</p>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-950">Activity log</h2>
          <p className="text-xs text-slate-500">{total.toLocaleString("en-IN")} records</p>
        </div>

        <form
          onSubmit={(event) => { event.preventDefault(); update({ search: search.trim() }); }}
          className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
        >
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, action or page" aria-label="Search" className={inputClass} />
          <select value={filters.type ?? ""} onChange={(event) => update({ type: event.target.value as ActivityType | "" })} aria-label="Type" className={inputClass}>
            <option value="">All types</option>
            {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input type="date" value={filters.from ?? ""} onChange={(event) => update({ from: event.target.value })} aria-label="From date" className={inputClass} />
          <input type="date" value={filters.to ?? ""} onChange={(event) => update({ to: event.target.value })} aria-label="To date" className={inputClass} />
          <button type="submit" className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white">Search</button>
        </form>

        {selectedPerson || filters.search || filters.type || filters.from || filters.to ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            {selectedPerson ? <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold text-white">Showing: {selectedPerson}</span> : null}
            {filters.userId ? <Link href={`/admin/users/${filters.userId}`} className="text-xs font-semibold text-slate-700 underline">Open user profile</Link> : null}
            <button type="button" onClick={clearFilters} className="text-xs font-semibold text-red-600 underline">Clear filters</button>
          </div>
        ) : null}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-3">Time</th>
                <th className="px-3 py-3">Who</th>
                <th className="px-3 py-3">What</th>
                <th className="px-3 py-3">Page / endpoint</th>
                <th className="px-3 py-3">From</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b border-slate-50 align-top">
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{timeLabel(event.createdAt)}</td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      disabled={!event.user && !event.visitorId}
                      onClick={() => followPerson(event.user, event.visitorId)}
                      className="block max-w-52 truncate text-left font-medium text-slate-900 enabled:hover:underline"
                    >
                      {personLabel(event.user, event.visitorId)}
                    </button>
                    {event.user ? <span className="block max-w-52 truncate text-xs text-slate-500">{event.user.email}</span> : null}
                  </td>
                  <td className="px-3 py-3">
                    <span className={`mr-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${TYPE_STYLES[event.type] ?? TYPE_STYLES.PAGE_VIEW}`}>
                      {TYPE_LABELS[event.type] ?? event.type}
                    </span>
                    <span className={event.status && event.status >= 400 ? "text-red-700" : "text-slate-700"}>{event.action}</span>
                  </td>
                  <td className="max-w-xs break-all px-3 py-3 font-mono text-xs text-slate-600">
                    {event.path}
                    {event.status && event.status >= 400 ? <span className="ml-1 text-red-600">({event.status})</span> : null}
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-500">
                    <p className="whitespace-nowrap">{event.ip === "unknown" ? "" : event.ip}</p>
                    <p className="whitespace-nowrap">{deviceLabel(event.userAgent)}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No activity matches these filters.</p> : null}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 text-sm">
          <button type="button" disabled={(filters.page ?? 1) <= 1} onClick={() => update({ page: (filters.page ?? 1) - 1 })} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40">
            Newer
          </button>
          <span className="text-xs text-slate-500">Page {filters.page ?? 1} of {totalPages}</span>
          <button type="button" disabled={(filters.page ?? 1) >= totalPages} onClick={() => update({ page: (filters.page ?? 1) + 1 })} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40">
            Older
          </button>
        </div>
      </section>

      <div className="mt-6">
        <AdminAuditLog />
      </div>
    </div>
  );
}

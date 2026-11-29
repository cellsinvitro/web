"use client";

import { useCallback, useEffect, useState } from "react";
import { acknowledgeSecurityEvent, fetchSecurityEvents, type SecurityEvent } from "@/lib/api-security";

const SEVERITY_STYLES: Record<SecurityEvent["severity"], string> = {
  HIGH: "bg-red-50 text-red-700",
  MEDIUM: "bg-amber-50 text-amber-800",
  LOW: "bg-slate-100 text-slate-600",
};

const label = (type: string) => type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const when = (value: string) =>
  new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function SecurityAlerts() {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [open, setOpen] = useState({ total: 0, high: 0 });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [openOnly, setOpenOnly] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchSecurityEvents(page, openOnly);
      setEvents(data.events);
      setOpen(data.open);
      setTotalPages(data.pagination.totalPages);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load security alerts");
    }
  }, [page, openOnly]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const review = async (id: string) => {
    try {
      await acknowledgeSecurityEvent(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update the alert");
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-950">
          Security alerts
          <span className={`ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${open.high ? "bg-red-600 text-white" : "bg-slate-100 text-slate-600"}`}>
            {open.total} to review{open.high ? ` · ${open.high} high` : ""}
          </span>
        </h2>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={openOnly} onChange={(e) => { setOpenOnly(e.target.checked); setPage(1); }} />
          Only unreviewed
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No alerts.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {events.map((event) => (
            <li key={event.id} className="flex flex-col items-start gap-2 py-3 sm:flex-row sm:justify-between sm:gap-3">
              <div className="w-full min-w-0 sm:flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  <span className={`mr-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${SEVERITY_STYLES[event.severity]}`}>{event.severity}</span>
                  {label(event.type)}
                </p>
                <p className="mt-1 text-sm break-words text-slate-600">{event.message}</p>
                <p className="mt-1 text-xs break-all text-slate-500">
                  {when(event.createdAt)}
                  {event.email ? ` · ${event.email}` : ""}
                  {event.ip && event.ip !== "unknown" ? ` · ${event.ip}` : ""}
                  {event.acknowledgedBy ? ` · reviewed by ${event.acknowledgedBy}` : ""}
                </p>
              </div>
              {!event.acknowledgedAt ? (
                <button type="button" onClick={() => void review(event.id)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  Mark reviewed
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {totalPages > 1 ? (
        <div className="mt-3 flex items-center justify-between text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Newer</button>
          <span className="text-xs text-slate-500">Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Older</button>
        </div>
      ) : null}
    </section>
  );
}

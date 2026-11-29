"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAuditLog, type AuditEntry } from "@/lib/api-security";

const when = (value: string) =>
  new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value)) ?? "—";

/** Only the fields that differ, so a change is readable at a glance. */
function changes(entry: AuditEntry) {
  const { before, after } = entry;
  if (!isRow(before) || !isRow(after)) return null;
  return Object.keys(after)
    .filter((key) => key !== "updatedAt" && JSON.stringify(before[key]) !== JSON.stringify(after[key]) && key in before)
    .map((key) => ({ key, from: before[key], to: after[key] }));
}

function Details({ entry }: { entry: AuditEntry }) {
  const diff = changes(entry);
  if (diff && diff.length > 0) {
    return (
      <ul className="space-y-1">
        {diff.map((change) => (
          <li key={change.key} className="break-all">
            <span className="font-semibold text-slate-700">{change.key}:</span>{" "}
            <span className="text-red-700 line-through">{show(change.from)}</span>{" → "}
            <span className="text-emerald-700">{show(change.to)}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <pre className="max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 text-[11px] whitespace-pre-wrap break-all">
      {JSON.stringify(entry.after ?? entry.before, null, 2)}
    </pre>
  );
}

export default function AdminAuditLog() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchAuditLog(page, search);
      setEntries(data.entries);
      setTotalPages(data.pagination.totalPages);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load admin changes");
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-950">Admin changes</h2>
        <form onSubmit={(e) => { e.preventDefault(); setSearch(input.trim()); setPage(1); }} className="flex gap-2">
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Admin, record type or ID" aria-label="Search admin changes" className="min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-950" />
          <button type="submit" className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white">Search</button>
        </form>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No changes recorded yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {entries.map((entry) => (
            <li key={entry.id} className="py-3">
              <details>
                <summary className="cursor-pointer text-sm break-words text-slate-800">
                  <span className="font-semibold">{entry.actorEmail}</span> · {entry.action} {entry.targetType}
                  <span className="ml-2 text-xs text-slate-500">{when(entry.createdAt)}</span>
                </summary>
                <div className="mt-2 text-xs text-slate-600">
                  {entry.targetId ? <p className="mb-1 break-all text-slate-500">ID {entry.targetId}</p> : null}
                  <Details entry={entry} />
                </div>
              </details>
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

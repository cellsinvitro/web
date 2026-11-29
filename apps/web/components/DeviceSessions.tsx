"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchSessions, revokeOtherSessions, revokeSession, type DeviceSession } from "@/lib/api-security";

function deviceName(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "App";
  const system = /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Windows/.test(userAgent) ? "Windows" : /Mac OS/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "";
  return system ? `${browser} on ${system}` : browser;
}

const when = (value: string) =>
  new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The devices signed in to this account, with the means to sign them out. */
export default function DeviceSessions() {
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSessions(await fetchSessions());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load devices");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign out");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Signed-in devices</h2>
          <p className="mt-1 text-sm text-slate-500">Sign out anything you do not recognise, then change your password.</p>
        </div>
        {sessions.length > 1 ? (
          <button type="button" disabled={busy} onClick={() => void run(revokeOtherSessions)} className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
            Sign out all other devices
          </button>
        ) : null}
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      {loading ? (
        <p className="mt-4 text-sm text-slate-500">Loading devices…</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {deviceName(session.userAgent)}
                  {session.current ? <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">This device</span> : null}
                </p>
                <p className="text-xs break-words text-slate-500">
                  Last active {when(session.lastUsedAt)}{session.ip && session.ip !== "unknown" ? ` · ${session.ip}` : ""}
                </p>
              </div>
              {!session.current ? (
                <button type="button" disabled={busy} onClick={() => void run(() => revokeSession(session.id))} className="text-sm font-semibold text-red-600 hover:underline disabled:opacity-50">
                  Sign out
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

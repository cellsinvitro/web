"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { enableMfa, fetchMfaStatus, startMfaSetup, verifyMfa, type MfaStatus } from "@/lib/api-security";
import AdminLoader from "@/components/AdminLoader";

const inputClass =
  "mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-center font-mono text-xl tracking-[0.3em] text-slate-950 outline-none focus:border-slate-950";
const buttonClass =
  "w-full rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const { logout } = useAuth();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Admin security</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{title}</h1>
        {children}
        <button type="button" onClick={() => logout()} className="mt-5 text-xs font-semibold text-slate-500 hover:underline">
          Sign out
        </button>
      </div>
    </main>
  );
}

/** Blocks the admin area until this session has passed two-factor sign-in. */
export default function MfaGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await fetchMfaStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to check two-factor sign-in");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const errorText = error ? <p role="alert" className="mt-3 text-sm text-red-600">{error}</p> : null;

  if (recoveryCodes) {
    return (
      <Panel title="Save your recovery codes">
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Each code works once if you lose your phone. They will not be shown again.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-950 p-4 font-mono text-sm text-white">
          {recoveryCodes.map((entry) => <li key={entry}>{entry}</li>)}
        </ul>
        <button type="button" onClick={() => void navigator.clipboard.writeText(recoveryCodes.join("\n"))} className="mt-3 text-xs font-semibold text-slate-700 underline">
          Copy all
        </button>
        <button type="button" onClick={() => { setRecoveryCodes(null); void load(); }} className={`${buttonClass} mt-4`}>
          I have saved them
        </button>
      </Panel>
    );
  }

  if (!status) {
    return error ? <Panel title="Two-factor sign-in">{errorText}</Panel> : <AdminLoader fullScreen />;
  }
  if (status.verified) return children;

  if (!status.enrolled) {
    return (
      <Panel title="Set up two-factor sign-in">
        {!setup ? (
          <>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Administrators must also enter a code from an authenticator app (Google Authenticator,
              Microsoft Authenticator, Authy or similar).
            </p>
            {errorText}
            <button type="button" disabled={busy} onClick={() => void run(async () => setSetup(await startMfaSetup()))} className={`${buttonClass} mt-5`}>
              {busy ? "Please wait…" : "Start setup"}
            </button>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void run(async () => { setRecoveryCodes((await enableMfa(code)).recoveryCodes); setCode(""); }); }}>
            <p className="mt-3 text-sm text-slate-600">1. Scan this with your authenticator app.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qrDataUrl} alt="Two-factor setup QR code" width={220} height={220} className="mx-auto mt-2" />
            <p className="text-center text-xs text-slate-500">Or type this key:</p>
            <p className="mt-1 break-all text-center font-mono text-sm text-slate-900 select-all">{setup.secret}</p>
            <label className="mt-4 block text-sm text-slate-600">
              2. Enter the 6-digit code it shows.
              <input required autoFocus inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={inputClass} />
            </label>
            {errorText}
            <button type="submit" disabled={busy || code.length !== 6} className={`${buttonClass} mt-4`}>
              {busy ? "Checking…" : "Turn on"}
            </button>
          </form>
        )}
      </Panel>
    );
  }

  return (
    <Panel title="Enter your code">
      <form onSubmit={(event) => { event.preventDefault(); void run(async () => { await verifyMfa(code.trim()); setCode(""); await load(); }); }}>
        <label className="mt-3 block text-sm text-slate-600">
          6-digit code from your authenticator app, or a recovery code
          <input required autoFocus maxLength={14} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} />
        </label>
        {errorText}
        <button type="submit" disabled={busy || !code.trim()} className={`${buttonClass} mt-4`}>
          {busy ? "Checking…" : "Continue"}
        </button>
      </form>
    </Panel>
  );
}

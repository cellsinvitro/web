"use client";

import Link from "next/link";
import { useState } from "react";
import { requestPasswordReset, resetPassword } from "@/lib/api-security";
import { MIN_PASSWORD_LENGTH, passwordHint } from "@/lib/password";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200";
const buttonClass =
  "w-full rounded-xl bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60";

export default function ForgotPasswordForm() {
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (step === "done") {
    return (
      <div className="mt-5 space-y-4">
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          Your password has been changed and all devices were signed out.
        </p>
        <Link href="/login" className={`${buttonClass} block text-center`}>Sign in</Link>
      </div>
    );
  }

  return (
    <form
      className="mt-5 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (step === "email") {
            const result = await requestPasswordReset(email.trim());
            setMessage(result.message);
            setStep("code");
          } else {
            await resetPassword({ email: email.trim(), code: code.trim(), password });
            setStep("done");
          }
        });
      }}
    >
      <label className="block text-sm font-medium text-slate-700">
        Email
        <input type="email" required autoComplete="email" value={email} readOnly={step === "code"} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      </label>
      {step === "code" ? (
        <>
          {message ? <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{message}</p> : null}
          <label className="block text-sm font-medium text-slate-700">
            6-digit code
            <input required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={inputClass} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            New password
            <input type="password" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            <span className="mt-1 block text-xs font-normal text-slate-500">{passwordHint}</span>
          </label>
        </>
      ) : null}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      <button type="submit" disabled={busy} className={buttonClass}>
        {busy ? "Please wait…" : step === "email" ? "Email me a code" : "Change password"}
      </button>
      <div className="flex justify-between text-xs font-semibold text-slate-600">
        <Link href="/login" className="hover:underline">Back to sign in</Link>
        {step === "code" ? <button type="button" onClick={() => { setStep("email"); setCode(""); setError(null); }} className="hover:underline">Use another email</button> : null}
      </div>
    </form>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import ForgotPasswordForm from "@/components/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Reset password | CellsInVitro",
  description: "Reset your CellsInVitro account password.",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-white px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <Image src="/images/logo.png" alt="CellsInVitro" width={36} height={36} className="h-9 w-9 object-contain" />
          <span className="text-base font-bold tracking-tight text-slate-950">CellsInVitro</span>
        </Link>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-950">Reset your password</h1>
        <ForgotPasswordForm />
      </div>
    </main>
  );
}

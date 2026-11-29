"use client";

import { useEffect, useRef } from "react";
import { CellSpinner } from "@/components/GlobalLoader";

/** Shown in a calculator's result area from the click until the result arrives. */
export default function CalculationLoader({ label = "Calculating your result…" }: { label?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // On small screens the result area is below the button.
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  return (
    <div ref={ref} role="status" aria-live="polite" className="flex min-h-40 flex-col items-center justify-center gap-4 py-6 text-center">
      <CellSpinner size={56} />
      <p className="text-sm font-semibold text-slate-700">{label}</p>
    </div>
  );
}

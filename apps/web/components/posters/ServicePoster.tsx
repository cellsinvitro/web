"use client";

import { useEffect, useState } from "react";
import PosterView from "./PosterView";
import { fetchPoster, type PosterContent } from "@/lib/api-posters";

/**
 * The admin-editable guide for a service page. Renders nothing while loading,
 * if it is switched off, or if the API is unavailable.
 */
export default function ServicePoster({ posterKey, className = "" }: { posterKey: string; className?: string }) {
  const [poster, setPoster] = useState<PosterContent | null>(null);
  const [hidden, setHidden] = useState(false);
  const storageKey = `civ_poster_hidden_${posterKey}`;

  useEffect(() => {
    let active = true;
    try {
      setHidden(window.localStorage.getItem(storageKey) === "1");
    } catch {
      // Private browsing: the guide simply stays visible.
    }
    fetchPoster(posterKey)
      .then((data) => {
        if (active) setPoster(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [posterKey, storageKey]);

  if (!poster?.enabled) return null;

  const toggle = (next: boolean) => {
    setHidden(next);
    try {
      window.localStorage.setItem(storageKey, next ? "1" : "0");
    } catch {
      // Preference is not remembered.
    }
  };

  return (
    <aside className={className} aria-label="How to use this page">
      {hidden ? (
        <button
          type="button"
          onClick={() => toggle(false)}
          className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <span aria-hidden>ⓘ</span> How to use this page
        </button>
      ) : (
        <PosterView poster={poster} onHide={() => toggle(true)} />
      )}
    </aside>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  fetchAdminPosters,
  resetAdminPoster,
  saveAdminPoster,
  uploadAdminPosterImage,
  type AdminPoster,
  type PosterContent,
  type PosterStep,
} from "@/lib/api-posters";
import PosterView from "@/components/posters/PosterView";
import { AdminSpinner } from "@/components/AdminLoader";
import { useConfirm } from "@/context/ConfirmContext";

const MAX_STEPS = 12;
const inputClass = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 outline-none focus:border-slate-950";
const labelClass = "block text-sm font-medium text-slate-700";

type TextKey =
  | "badge" | "title" | "subtitle" | "footnote" | "imageUrl" | "imageAlt" | "videoUrl" | "videoLabel"
  | "ctaLabel" | "ctaHref" | "secondaryLabel" | "secondaryHref";

export default function AdminPostersPage() {
  const [posters, setPosters] = useState<AdminPoster[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [draft, setDraft] = useState<PosterContent | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const confirm = useConfirm();

  const open = useCallback((poster: AdminPoster) => {
    setActiveKey(poster.key);
    setDraft(poster.content);
    setDirty(false);
    setError(null);
    setMessage(null);
  }, []);

  useEffect(() => {
    fetchAdminPosters()
      .then((data) => {
        setPosters(data);
        if (data[0]) open(data[0]);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Unable to load posters"))
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const active = posters.find((poster) => poster.key === activeKey);

  const change = (patch: Partial<PosterContent>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    setDirty(true);
    setMessage(null);
  };

  const changeStep = (index: number, patch: Partial<PosterStep>) => {
    if (!draft) return;
    change({ steps: draft.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)) });
  };

  const moveStep = (index: number, offset: number) => {
    if (!draft) return;
    const steps = [...draft.steps];
    const target = index + offset;
    const [moved] = steps.splice(index, 1);
    if (!moved || target < 0 || target > steps.length) return;
    steps.splice(target, 0, moved);
    change({ steps });
  };

  const choose = async (poster: AdminPoster) => {
    if (poster.key === activeKey) return;
    if (dirty && !(await confirm({ title: "Discard changes?", message: "You have unsaved changes on this poster.", confirmLabel: "Discard", variant: "danger" }))) return;
    open(poster);
  };

  const applySaved = (content: PosterContent, customized: boolean) => {
    setPosters((current) => current.map((poster) => (poster.key === activeKey ? { ...poster, content, customized } : poster)));
    setDraft(content);
    setDirty(false);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      applySaved(await saveAdminPoster(activeKey, draft), true);
      setMessage("Saved. The page now shows this poster. Invalid links or colours were replaced if any were entered.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save");
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!(await confirm({ title: "Restore the original poster?", message: "Your saved text, image and colours for this page will be removed.", confirmLabel: "Restore", variant: "danger" }))) return;
    setSaving(true);
    setError(null);
    try {
      applySaved(await resetAdminPoster(activeKey), false);
      setMessage("Original poster restored.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset");
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      change({ imageUrl: await uploadAdminPosterImage(file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <AdminSpinner size={36} />
        <span className="text-xs text-slate-400">Loading posters…</span>
      </div>
    );
  }

  const field = (key: TextKey, label: string, options: { multiline?: boolean; placeholder?: string } = {}) =>
    draft ? (
      <label className={labelClass}>
        {label}
        {options.multiline ? (
          <textarea rows={3} value={draft[key]} placeholder={options.placeholder} onChange={(event) => change({ [key]: event.target.value })} className={inputClass} />
        ) : (
          <input value={draft[key]} placeholder={options.placeholder} onChange={(event) => change({ [key]: event.target.value })} className={inputClass} />
        )}
      </label>
    ) : null;

  return (
    <div className="px-4 py-6 sm:px-8 sm:py-8">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Content</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Service page posters</h1>
      <p className="mt-1 text-sm text-slate-500">Edit the “how to use” guide shown on each service page.</p>

      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p> : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {posters.map((poster) => (
          <button
            key={poster.key}
            type="button"
            onClick={() => void choose(poster)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium ${poster.key === activeKey ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
          >
            {poster.name}
            {!poster.content.enabled ? " (hidden)" : poster.customized ? " •" : ""}
          </button>
        ))}
      </div>

      {draft && active ? (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <input type="checkbox" checked={draft.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
              Show this poster on the page
            </label>

            {field("badge", "Small label")}
            {field("title", "Title")}
            {field("subtitle", "Description", { multiline: true })}

            <fieldset className="space-y-3 border-t border-slate-100 pt-4">
              <legend className="text-sm font-semibold text-slate-900">Steps</legend>
              {draft.steps.map((step, index) => (
                <div key={index} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="text-slate-500">Step {index + 1}</span>
                    <span className="flex gap-3">
                      <button type="button" disabled={index === 0} onClick={() => moveStep(index, -1)} className="text-slate-700 disabled:opacity-30">Up</button>
                      <button type="button" disabled={index === draft.steps.length - 1} onClick={() => moveStep(index, 1)} className="text-slate-700 disabled:opacity-30">Down</button>
                      <button type="button" onClick={() => change({ steps: draft.steps.filter((_, i) => i !== index) })} className="text-red-600">Remove</button>
                    </span>
                  </div>
                  <input aria-label={`Step ${index + 1} title`} value={step.title} placeholder="Step title" onChange={(event) => changeStep(index, { title: event.target.value })} className={inputClass} />
                  <textarea aria-label={`Step ${index + 1} description`} rows={2} value={step.description} placeholder="What to do" onChange={(event) => changeStep(index, { description: event.target.value })} className={inputClass} />
                </div>
              ))}
              {draft.steps.length < MAX_STEPS ? (
                <button type="button" onClick={() => change({ steps: [...draft.steps, { title: "New step", description: "" }] })} className="w-full rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  + Add step
                </button>
              ) : null}
              <label className={labelClass}>
                Steps per row on large screens
                <select value={draft.columns} onChange={(event) => change({ columns: Number(event.target.value) })} className={inputClass}>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </fieldset>

            <fieldset className="space-y-3 border-t border-slate-100 pt-4">
              <legend className="text-sm font-semibold text-slate-900">Image and video</legend>
              <label className={labelClass}>
                Upload image (JPEG, PNG, WEBP or GIF, up to 10 MB)
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} className="mt-1.5 block w-full text-xs" />
              </label>
              {uploading ? <p className="text-xs text-slate-500">Uploading…</p> : null}
              {field("imageUrl", "Image address", { placeholder: "https://…" })}
              {draft.imageUrl ? <button type="button" onClick={() => change({ imageUrl: "" })} className="text-xs font-semibold text-red-600">Remove image</button> : null}
              {field("imageAlt", "Image description (for screen readers)")}
              {field("videoUrl", "Video link", { placeholder: "https://…" })}
              {field("videoLabel", "Video button text")}
            </fieldset>

            <fieldset className="space-y-3 border-t border-slate-100 pt-4">
              <legend className="text-sm font-semibold text-slate-900">Buttons and footnote</legend>
              {field("ctaLabel", "Main button text")}
              {field("ctaHref", "Main button link", { placeholder: "/contact or https://…" })}
              {field("secondaryLabel", "Second link text")}
              {field("secondaryHref", "Second link", { placeholder: "/contact or https://…" })}
              {field("footnote", "Footnote")}
            </fieldset>

            <fieldset className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
              <legend className="text-sm font-semibold text-slate-900">Colours</legend>
              {([["backgroundColor", "Background"], ["textColor", "Text"], ["accentColor", "Accent"]] as const).map(([key, label]) => (
                <label key={key} className={labelClass}>
                  {label}
                  <input type="color" value={draft[key]} onChange={(event) => change({ [key]: event.target.value })} className="mt-1.5 h-10 w-full cursor-pointer rounded-lg border border-slate-200 bg-white p-1" />
                </label>
              ))}
            </fieldset>

            <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap gap-2 rounded-b-2xl border-t border-slate-100 bg-white p-5">
              <button type="submit" disabled={saving || uploading || !dirty} className="flex-1 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
                {saving ? "Saving…" : "Save poster"}
              </button>
              <button type="button" disabled={saving || !active.customized} onClick={() => void reset()} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-40">
                Restore original
              </button>
              {message ? <p role="status" className="w-full text-xs text-emerald-700">{message}</p> : null}
            </div>
          </form>

          <div className="min-w-0 xl:sticky xl:top-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Preview{dirty ? " (not saved)" : ""}</p>
              <Link href={active.route} target="_blank" className="text-xs font-semibold text-slate-700 underline">Open page</Link>
            </div>
            {!draft.enabled ? <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This poster is switched off and will not appear on the page.</p> : null}
            <PosterView poster={draft} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

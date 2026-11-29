import Link from "next/link";
import type { PosterContent } from "@/lib/api-posters";

const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
};

function PosterLink({ href, className, style, children }: {
  href: string;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return href.startsWith("/") ? (
    <Link href={href} className={className} style={style}>{children}</Link>
  ) : (
    <a href={href} className={className} style={style} target={href.startsWith("#") ? undefined : "_blank"} rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** Presentation of a "how to use this page" poster. Used publicly and in the admin preview. */
export default function PosterView({ poster, onHide }: { poster: PosterContent; onHide?: () => void }) {
  const accentButton = { backgroundColor: poster.accentColor, color: poster.backgroundColor };

  return (
    <div
      className="overflow-hidden rounded-3xl p-5 text-left shadow-sm sm:p-8"
      style={{ backgroundColor: poster.backgroundColor, color: poster.textColor }}
    >
      <div className="flex items-start justify-between gap-4">
        {poster.badge ? (
          <span
            className="rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em]"
            style={{ borderColor: poster.accentColor, color: poster.accentColor }}
          >
            {poster.badge}
          </span>
        ) : <span />}
        {onHide ? (
          <button type="button" onClick={onHide} className="shrink-0 text-xs font-semibold underline underline-offset-2 opacity-75 hover:opacity-100">
            Hide guide
          </button>
        ) : null}
      </div>

      <div className={poster.imageUrl ? "mt-4 flex flex-col gap-6 md:flex-row md:items-center md:justify-between" : "mt-4"}>
        <div className="min-w-0 max-w-3xl">
          {poster.title ? <h2 className="text-2xl font-bold tracking-tight wrap-break-word sm:text-3xl">{poster.title}</h2> : null}
          {poster.subtitle ? <p className="mt-2 text-sm leading-6 whitespace-pre-line opacity-85">{poster.subtitle}</p> : null}
        </div>
        {poster.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster.imageUrl} alt={poster.imageAlt || poster.title} className="max-h-56 w-full rounded-2xl object-contain md:w-80 md:shrink-0" />
        ) : null}
      </div>

      {poster.steps.length > 0 ? (
        <ol className={`mt-6 grid gap-3 ${COLUMNS[poster.columns] || COLUMNS[4]}`}>
          {poster.steps.map((step, index) => (
            <li key={`${index}-${step.title}`} className="relative overflow-hidden rounded-2xl p-4">
              {/* Tint taken from the text colour, so any theme stays readable. */}
              <span aria-hidden className="absolute inset-0 opacity-[0.07]" style={{ backgroundColor: poster.textColor }} />
              <div className="relative flex gap-3 sm:block">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={accentButton}>
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold wrap-break-word sm:mt-3">{step.title}</p>
                  <p className="mt-1 text-xs leading-5 whitespace-pre-line wrap-break-word opacity-80">{step.description}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {poster.ctaLabel || poster.secondaryLabel || poster.videoUrl || poster.footnote ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {poster.ctaLabel && poster.ctaHref ? (
            <PosterLink href={poster.ctaHref} className="rounded-xl px-4 py-2.5 text-sm font-semibold" style={accentButton}>
              {poster.ctaLabel}
            </PosterLink>
          ) : null}
          {poster.videoUrl ? (
            <PosterLink href={poster.videoUrl} className="rounded-xl border px-4 py-2.5 text-sm font-semibold" style={{ borderColor: poster.accentColor }}>
              ▶ {poster.videoLabel || "Watch the walkthrough"}
            </PosterLink>
          ) : null}
          {poster.secondaryLabel && poster.secondaryHref ? (
            <PosterLink href={poster.secondaryHref} className="text-sm font-semibold underline underline-offset-4">
              {poster.secondaryLabel}
            </PosterLink>
          ) : null}
          {poster.footnote ? <p className="w-full text-xs opacity-70">{poster.footnote}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

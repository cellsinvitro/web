import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { CONTACT_EMAIL } from "@/lib/contact";

export type LegalSection = {
  title: string;
  paragraphs?: string[];
  points?: string[];
};

type LegalPageProps = {
  title: string;
  summary: string;
  effectiveDate: string;
  sections: LegalSection[];
  related: { label: string; href: string };
};

export default function LegalPage({ title, summary, effectiveDate, sections, related }: LegalPageProps) {
  return (
    <main>
      <Navbar />
      <section className="bg-white pb-20 pt-28 sm:pb-24 sm:pt-36">
        <div className="mx-auto max-w-4xl px-6 lg:px-8">
          <header className="border-b border-slate-200 pb-10">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-slate-400">Legal</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">{title}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-slate-500">{summary}</p>
            <p className="mt-4 text-xs font-medium uppercase tracking-[0.18em] text-slate-400">Effective {effectiveDate}</p>
          </header>
          <div className="divide-y divide-slate-200">
            {sections.map((section) => (
              <section key={section.title} className="py-8">
                <h2 className="text-xl font-semibold tracking-tight text-slate-950">{section.title}</h2>
                {section.paragraphs?.map((paragraph) => (
                  <p key={paragraph} className="mt-3 text-sm leading-7 text-slate-600">{paragraph}</p>
                ))}
                {section.points ? (
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-slate-600">
                    {section.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm leading-7 text-slate-600">
            Questions? Email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-slate-950 underline">{CONTACT_EMAIL}</a>
            {" "}or read our{" "}
            <Link href={related.href} className="font-semibold text-slate-950 underline">{related.label}</Link>.
          </div>
        </div>
      </section>
      <Footer />
    </main>
  );
}

import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";

/**
 * "How to use this page" posters. Defaults live here; anything an admin saves
 * is stored in ServicePoster and replaces the default for that page.
 */

export type PosterStep = { title: string; description: string };

export type PosterContent = {
  enabled: boolean;
  badge: string;
  title: string;
  subtitle: string;
  steps: PosterStep[];
  footnote: string;
  imageUrl: string;
  imageAlt: string;
  videoUrl: string;
  videoLabel: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryLabel: string;
  secondaryHref: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  columns: number;
};

const THEME = { backgroundColor: "#0f172a", textColor: "#ffffff", accentColor: "#38bdf8" };

function poster(
  badge: string,
  title: string,
  subtitle: string,
  steps: Array<[string, string]>,
  extra: Partial<PosterContent> = {}
): PosterContent {
  return {
    enabled: true,
    badge,
    title,
    subtitle,
    steps: steps.map(([t, d]) => ({ title: t, description: d })),
    footnote: "Need help? Write to info@cellsinvitro.com",
    imageUrl: "",
    imageAlt: "",
    videoUrl: "",
    videoLabel: "Watch the walkthrough",
    ctaLabel: "",
    ctaHref: "",
    secondaryLabel: "Contact us",
    secondaryHref: "/contact",
    ...THEME,
    columns: 4,
    ...extra,
  };
}

export const POSTER_DEFINITIONS = [
  {
    key: "lms",
    name: "LMS Suite",
    route: "/LMS",
    defaults: poster("How to use", "Get started with the LMS Suite", "Run your lab's storage, stock, logbook and budget from one place.", [
      ["Choose your modules", "Pick Repository, Stock, Budget or Logbook, or take the full pass."],
      ["Unlock access", "Pay securely online. Access appears on your account immediately."],
      ["Open a module", "Select a module card or tab to open its workspace."],
      ["Invite your team", "Use Access Rights to invite members and control what each can do."],
    ]),
  },
  {
    key: "cryosearch",
    name: "CryoSearch Repository",
    route: "/cyrosearch",
    defaults: poster("How to use", "Organise your cryogenic repository", "Find any vial in seconds and keep a complete history of what moved.", [
      ["Create a lab", "Add your lab, then its containers, racks and boxes."],
      ["Fill the boxes", "Open a box and click a position to store a vial with its details."],
      ["Search", "Look up a cell line to see exactly where each vial is."],
      ["Share safely", "Invite a collaborator by email and share only the items you choose."],
    ]),
  },
  {
    key: "tools",
    name: "Tools (all calculators)",
    route: "/tools",
    defaults: poster("How to use", "Scientific calculators", "Pick a calculator, enter your values and calculate.", [
      ["Sign in", "Calculations need a free account."],
      ["Pick a tool", "IC50, cell counting, molarity or dilution."],
      ["Calculate", "Enter values with the correct units and press Calculate."],
      ["Go unlimited", "Subscribe if you need more than the free daily calculations."],
    ]),
  },
  {
    key: "tool-ic50",
    name: "IC50 Calculator",
    route: "/tools/ic50",
    defaults: poster("How to use", "Fit a dose-response curve", "Estimate IC50 from your concentration and response data.", [
      ["Enter data", "Add at least four concentration and response points."],
      ["Check units", "Choose the concentration unit and response type."],
      ["Calculate", "Press Calculate to fit the four-parameter logistic curve."],
      ["Review", "Check the curve and fit quality before reporting the value."],
    ]),
  },
  {
    key: "tool-cell-counting",
    name: "Cell Counting Calculator",
    route: "/tools/cell-counting",
    defaults: poster("How to use", "Count cells with a hemocytometer", "Get concentration, viability and total cells.", [
      ["Load the chamber", "Mix the sample with trypan blue and load the hemocytometer."],
      ["Count squares", "Count viable and dead cells in the large squares."],
      ["Enter values", "Add the counts, squares counted and dilution factor."],
      ["Calculate", "Press Calculate to see concentration and viability."],
    ]),
  },
  {
    key: "tool-molarity",
    name: "Molarity Calculator",
    route: "/tools/molarity",
    defaults: poster("How to use", "Prepare a solution", "Find the mass to weigh, or the molarity you made.", [
      ["Choose a mode", "Calculate required mass, or resulting molarity."],
      ["Molecular weight", "Enter the value from the reagent label (g/mol)."],
      ["Add amounts", "Enter volume and concentration or mass with units."],
      ["Calculate", "Press Calculate and weigh out the result."],
    ]),
  },
  {
    key: "tool-dilution",
    name: "Dilution Calculator",
    route: "/tools/dilution",
    defaults: poster("How to use", "Dilute a stock solution", "C1 V1 = C2 V2, with unit conversion done for you.", [
      ["Stock", "Enter the stock concentration."],
      ["Target", "Enter the concentration and final volume you need."],
      ["Calculate", "Press Calculate."],
      ["Mix", "Add the stock volume, then top up with diluent."],
    ]),
  },
  {
    key: "courses",
    name: "Courses",
    route: "/courses",
    defaults: poster("How to use", "Learn with our courses", "From enrolment to certificate.", [
      ["Browse", "Open a course or package to see its syllabus."],
      ["Enrol", "Sign in and complete payment to unlock it."],
      ["Study", "Work through videos, notes, quizzes and assignments in your dashboard."],
      ["Get certified", "Finish every required module to receive a verifiable certificate."],
    ]),
  },
  {
    key: "kits",
    name: "Research Kits",
    route: "/kits",
    defaults: poster("How to order", "Order research kits", "Choose a kit and track it to your lab.", [
      ["Browse", "Open a category and select a kit to read its contents."],
      ["Order", "Add quantity and shipping details, then pay securely."],
      ["Track", "Follow the status under Dashboard → Orders."],
      ["Change of plan?", "You can cancel from Orders until the kit is shipped."],
    ], { secondaryLabel: "Shipping policy", secondaryHref: "/shipping-policy" }),
  },
  {
    key: "resources",
    name: "Resource Library",
    route: "/resources",
    defaults: poster("How to use", "Use the resource library", "Protocols and study material in one place.", [
      ["Browse", "Open a module to see its files."],
      ["Preview", "Preview a file before buying."],
      ["Unlock", "Buy a single file, a module or the whole library."],
      ["Download", "Your unlocked files stay available in your dashboard."],
    ]),
  },
  {
    key: "consultancy",
    name: "Consultancy",
    route: "/dashboard/consultancy",
    defaults: poster("How to book", "Book an expert consultation", "One-to-one guidance for your research.", [
      ["Choose an expert", "Filter by category and open a profile."],
      ["Pick a slot", "Select a date, time and consultation type."],
      ["Pay", "Your booking is confirmed after payment."],
      ["Reschedule or cancel", "Cancel at least 24 hours before the session from My bookings."],
    ], { secondaryLabel: "Refund policy", secondaryHref: "/refund-policy" }),
  },
  {
    key: "document-services",
    name: "Document Services",
    route: "/document-services",
    defaults: poster("How to order", "Get your manuscript edited", "Upfront pricing for editing and formatting.", [
      ["Pick a service", "Grammar, proofreading, formatting or citations."],
      ["Upload", "Add your Word file to detect the word or page count."],
      ["Pay", "Check the quote and pay online."],
      ["Receive", "We deliver the edited document to your email."],
    ]),
  },
  {
    key: "chatbot",
    name: "AI Chatbot",
    route: "/chatbot",
    defaults: poster("How to use", "Ask CellsInVitro AI", "A biology-only study and lab assistant.", [
      ["Ask clearly", "Type one biology or lab question at a time."],
      ["Add context", "Mention concentrations, cell line or protocol step."],
      ["Follow up", "Ask for more detail or step-by-step working."],
      ["Verify", "Always confirm critical values against a trusted source."],
    ]),
  },
] as const;

export function findPosterDefinition(key: string) {
  return POSTER_DEFINITIONS.find((definition) => definition.key === key) ?? null;
}

function text(value: unknown, fallback: string, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

/** Only same-site paths, anchors, web and mail links: never `javascript:` etc. */
function link(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  const href = value.trim().slice(0, 500);
  if (!href) return "";
  return /^(\/(?![/\\])|#|https?:\/\/|mailto:|tel:)/i.test(href) ? href : "";
}

function color(value: unknown, fallback: string) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : fallback;
}

/** Turn untrusted input into a complete, safe poster. */
export function normalizePoster(input: unknown, base: PosterContent): PosterContent {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const steps = Array.isArray(raw.steps)
    ? raw.steps
        .slice(0, 12)
        .map((step) => {
          const s = (step && typeof step === "object" ? step : {}) as Record<string, unknown>;
          return { title: text(s.title, "", 120), description: text(s.description, "", 500) };
        })
        .filter((step) => step.title || step.description)
    : base.steps;
  const columns = Number(raw.columns);

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
    badge: text(raw.badge, base.badge, 60),
    title: text(raw.title, base.title, 160),
    subtitle: text(raw.subtitle, base.subtitle, 500),
    steps,
    footnote: text(raw.footnote, base.footnote, 300),
    imageUrl: link(raw.imageUrl, base.imageUrl),
    imageAlt: text(raw.imageAlt, base.imageAlt, 200),
    videoUrl: link(raw.videoUrl, base.videoUrl),
    videoLabel: text(raw.videoLabel, base.videoLabel, 60),
    ctaLabel: text(raw.ctaLabel, base.ctaLabel, 60),
    ctaHref: link(raw.ctaHref, base.ctaHref),
    secondaryLabel: text(raw.secondaryLabel, base.secondaryLabel, 60),
    secondaryHref: link(raw.secondaryHref, base.secondaryHref),
    backgroundColor: color(raw.backgroundColor, base.backgroundColor),
    textColor: color(raw.textColor, base.textColor),
    accentColor: color(raw.accentColor, base.accentColor),
    columns: Number.isInteger(columns) && columns >= 1 && columns <= 4 ? columns : base.columns,
  };
}

export async function getPoster(key: string) {
  const definition = findPosterDefinition(key);
  if (!definition) return null;
  const saved = await prisma.servicePoster.findUnique({ where: { key } });
  return normalizePoster(saved?.content, definition.defaults);
}

export async function listPosters() {
  const saved = await prisma.servicePoster.findMany();
  const byKey = new Map(saved.map((row) => [row.key, row]));
  return POSTER_DEFINITIONS.map((definition) => {
    const row = byKey.get(definition.key);
    return {
      key: definition.key,
      name: definition.name,
      route: definition.route,
      customized: Boolean(row),
      updatedAt: row?.updatedAt.toISOString() ?? null,
      content: normalizePoster(row?.content, definition.defaults),
    };
  });
}

export async function savePoster(key: string, input: unknown) {
  const definition = findPosterDefinition(key);
  if (!definition) return null;
  const content = normalizePoster(input, definition.defaults) as unknown as Prisma.InputJsonValue;
  await prisma.servicePoster.upsert({
    where: { key },
    create: { key, content },
    update: { content },
  });
  return getPoster(key);
}

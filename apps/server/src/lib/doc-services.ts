import { HTTPException } from "hono/http-exception";

/**
 * Authoritative prices (in rupees) for document services. Keep in step with
 * apps/web/components/DocumentServices/DocumentModificationTool.tsx.
 * The browser never decides what a service costs.
 */
const SERVICES: Record<string, { minRate: number; maxRate: number; fixedQuantity?: number }> = {
  "Grammar & Syntax Correction": { minRate: 0.9, maxRate: 0.9 },
  "Comprehensive Proofreading": { minRate: 0.5, maxRate: 0.5 },
  "Document & Layout Formatting": { minRate: 100, maxRate: 100 },
  // The customer chooses a citation rate within this range.
  "Citation & Reference Formatting": { minRate: 20, maxRate: 50 },
  "1-Page Sample Edit Trial": { minRate: 100, maxRate: 100, fixedQuantity: 1 },
};

const MAX_QUANTITY = 1_000_000;

export function priceDocumentService(title: string, quantity: unknown, requestedRate: unknown) {
  const service = Object.hasOwn(SERVICES, title) ? SERVICES[title] : undefined;
  if (!service) {
    throw new HTTPException(400, { message: "Unknown document service" });
  }

  const units = service.fixedQuantity ?? Number(quantity);
  if (!Number.isInteger(units) || units < 1 || units > MAX_QUANTITY) {
    throw new HTTPException(400, { message: "A valid quantity is required for this service" });
  }

  const rate = Number(requestedRate);
  const appliedRate = Number.isFinite(rate)
    ? Math.min(service.maxRate, Math.max(service.minRate, rate))
    : service.minRate;

  return { title, quantity: units, amountRupees: Math.max(1, Math.round(units * appliedRate)) };
}

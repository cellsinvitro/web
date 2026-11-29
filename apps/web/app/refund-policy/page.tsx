import type { Metadata } from "next";
import LegalPage, { type LegalSection } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy | CellsInVitro",
  description: "How to cancel research kit orders and consultations, and how CellsInVitro refunds payments.",
};

// The cancellation rules here are enforced by apps/server/src/lib/cancellation.ts.
const sections: LegalSection[] = [
  {
    title: "Cancelling a research kit order",
    points: [
      "You can cancel a paid kit order yourself from Dashboard → Orders at any time before it is shipped (while it is Processing, Confirmed or Packed).",
      "Once an order has been shipped it can no longer be cancelled online. Contact us and we will tell you whether it can be stopped or returned.",
      "If we cannot fulfil an order, for example because an item is unavailable, we will cancel it and refund the full amount.",
    ],
  },
  {
    title: "Cancelling a consultation",
    points: [
      "You can cancel a confirmed session from Dashboard → Consultancy up to 24 hours before its start time (India Standard Time) for a full refund.",
      "Cancellations made less than 24 hours before the session, and missed sessions, are not refundable.",
      "If we or the consultant cancel a session, you receive a full refund or may choose another slot.",
      "If a slot is taken by someone else while your payment is completing, the booking is cancelled and your payment is refunded in full.",
    ],
  },
  {
    title: "Damaged, defective or incorrect kits",
    paragraphs: [
      `Tell us within 48 hours of delivery by emailing ${CONTACT_EMAIL} with your order ID and photographs of the package and contents. After we confirm the problem we will replace the item or refund it.`,
      "Because research reagents depend on correct storage and handling, opened or used kits cannot otherwise be returned.",
    ],
  },
  {
    title: "Digital products and services",
    points: [
      "Courses, course packages, resource library downloads, tool subscriptions and Lab Management Suite access are delivered immediately and are not refundable once access has been granted.",
      "Document editing services are not refundable after work on your document has started.",
      "We always refund duplicate charges, and payments for access that we were unable to provide.",
    ],
  },
  {
    title: "How refunds are paid",
    paragraphs: [
      "Approved refunds are returned to the original payment method. We normally initiate them within 3 business days, and your bank or payment provider usually credits them within a further 5–7 business days.",
      "The status of a cancelled order or consultation shows in your dashboard as Refund in progress and then Refunded.",
    ],
  },
];

export default function RefundPolicyPage() {
  return (
    <LegalPage
      title="Refund & Cancellation Policy"
      summary="When you can cancel a research kit order or consultation, and how refunds work."
      effectiveDate="November 29, 2026"
      sections={sections}
      related={{ label: "Shipping Policy", href: "/shipping-policy" }}
    />
  );
}

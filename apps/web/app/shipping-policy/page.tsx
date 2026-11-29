import type { Metadata } from "next";
import LegalPage, { type LegalSection } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Shipping Policy | CellsInVitro",
  description: "How CellsInVitro processes, ships and tracks research kit orders.",
};

const sections: LegalSection[] = [
  {
    title: "What we ship",
    paragraphs: [
      "This policy covers physical research kits ordered through CellsInVitro. Courses, digital resources, software access, consultations and document services are delivered online and are not shipped.",
    ],
  },
  {
    title: "Where we ship",
    paragraphs: [
      `We currently ship to addresses within India. For international orders, email ${CONTACT_EMAIL} before ordering so we can confirm availability, cost and any import requirements.`,
    ],
  },
  {
    title: "Processing and delivery times",
    points: [
      "Orders are normally packed and dispatched within 2–4 business days of payment.",
      "Delivery within India usually takes a further 3–7 business days, depending on the destination.",
      "Weekends, public holidays, weather and carrier disruption can extend these estimates. We will tell you about significant delays.",
    ],
  },
  {
    title: "Shipping charges",
    paragraphs: [
      "Standard shipping within India is free unless a different charge is shown before you pay.",
    ],
  },
  {
    title: "Tracking your order",
    paragraphs: [
      "Follow your order under Dashboard → Orders. Each stage (Processing, Confirmed, Packed, Shipped, Out for Delivery and Delivered) appears on the timeline, with the carrier and tracking number once available.",
    ],
  },
  {
    title: "Receiving your kit",
    points: [
      "Provide a complete address and a reachable phone number. Ensure someone can receive the parcel at a laboratory or other suitable location.",
      "Check the package on arrival and store the contents at the temperature stated in the product documentation.",
      "Report damage, leakage or missing items within 48 hours with your order ID and photographs.",
      "If a parcel is returned to us because the address was wrong or delivery was refused, we will contact you to arrange re-shipping, which may carry an additional charge.",
    ],
  },
];

export default function ShippingPolicyPage() {
  return (
    <LegalPage
      title="Shipping Policy"
      summary="How research kit orders are processed, delivered and tracked."
      effectiveDate="November 29, 2026"
      sections={sections}
      related={{ label: "Refund & Cancellation Policy", href: "/refund-policy" }}
    />
  );
}

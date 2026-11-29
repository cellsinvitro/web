import { HTTPException } from "hono/http-exception";
import type { KitFulfillmentStatus } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { notifyCancellation } from "./email.js";

/**
 * Cancellation rules. The Refund Policy page (apps/web/app/refund-policy)
 * states the same rules to customers; change both together.
 */

/** Customers may cancel a kit order until it is handed to the carrier. */
const CUSTOMER_CANCELLABLE_KIT: KitFulfillmentStatus[] = ["PROCESSING", "CONFIRMED", "PACKED"];
/** Admins may also cancel an order in transit, but not a finished one. */
const ADMIN_CANCELLABLE_KIT: KitFulfillmentStatus[] = [
  ...CUSTOMER_CANCELLABLE_KIT,
  "SHIPPED",
  "OUT_FOR_DELIVERY",
];

/** Customers may cancel a consultation up to this many hours before it starts. */
export const CONSULTANCY_CANCEL_WINDOW_HOURS = 24;

export type CancelledBy = "USER" | "ADMIN";

export function normalizeReason(value: unknown) {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, 500) || null;
}

export function canCustomerCancelKit(order: {
  kitId: string | null;
  status: string;
  fulfillmentStatus: KitFulfillmentStatus | null;
}) {
  return Boolean(
    order.kitId &&
      order.status === "COMPLETED" &&
      CUSTOMER_CANCELLABLE_KIT.includes(order.fulfillmentStatus || "PROCESSING")
  );
}

/** Slot dates are stored as midnight UTC and start times as India local time. */
export function consultationStart(date: Date, startTime: string) {
  const day = date.toISOString().slice(0, 10);
  const match = /^(\d{1,2}):(\d{2})/.exec(startTime.trim());
  if (!match) return null;
  let hours = Number(match[1]);
  if (/pm/i.test(startTime) && hours < 12) hours += 12;
  if (/am/i.test(startTime) && hours === 12) hours = 0;
  const start = new Date(`${day}T${String(hours).padStart(2, "0")}:${match[2]}:00+05:30`);
  return Number.isNaN(start.getTime()) ? null : start;
}

export function canCustomerCancelBooking(booking: { status: string; date: Date; startTime: string }) {
  if (booking.status !== "CONFIRMED") return false;
  const start = consultationStart(booking.date, booking.startTime);
  if (!start) return false;
  return start.getTime() - Date.now() >= CONSULTANCY_CANCEL_WINDOW_HOURS * 60 * 60 * 1000;
}

export async function cancelKitOrder(input: {
  paymentId: string;
  by: CancelledBy;
  actorId: string;
  reason: string | null;
}) {
  const allowed = input.by === "ADMIN" ? ADMIN_CANCELLABLE_KIT : CUSTOMER_CANCELLABLE_KIT;

  const order = await prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!current || !current.kitId) {
      throw new HTTPException(404, { message: "Order not found" });
    }
    const refundDue = current.amount > 0 && current.provider === "RAZORPAY";

    // Conditional update: only one of two simultaneous requests can succeed,
    // and an order that has just shipped can no longer be cancelled.
    const claimed = await tx.payment.updateMany({
      where: {
        id: current.id,
        status: "COMPLETED",
        OR: [
          { fulfillmentStatus: { in: allowed } },
          // Older orders may have no status yet.
          { fulfillmentStatus: null },
        ],
      },
      data: {
        fulfillmentStatus: "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: input.by,
        cancellationReason: input.reason,
        refundStatus: refundDue ? "PENDING" : "NOT_REQUIRED",
      },
    });
    if (claimed.count !== 1) {
      throw new HTTPException(409, {
        message: "This order can no longer be cancelled. Please contact info@cellsinvitro.com.",
      });
    }

    await tx.researchKit.updateMany({
      where: { id: current.kitId },
      data: { stock: { increment: current.quantity } },
    });
    await tx.kitOrderEvent.create({
      data: {
        paymentId: current.id,
        status: "CANCELLED",
        note: `Cancelled by ${input.by === "ADMIN" ? "CellsInVitro" : "customer"}${input.reason ? `: ${input.reason}` : ""}`,
        actorId: input.actorId,
      },
    });
    return { ...current, refundDue };
  });

  const user = await prisma.user.findUnique({ where: { id: order.userId }, select: { email: true } });
  void notifyCancellation({
    kind: "Kit order",
    reference: order.id,
    title: order.itemTitle || "Research kit",
    customerEmail: order.customerEmail || user?.email,
    cancelledBy: input.by,
    reason: input.reason,
    refundDue: order.refundDue,
  });
}

export async function cancelConsultation(input: {
  bookingId: string;
  by: CancelledBy;
  reason: string | null;
}) {
  const booking = await prisma.$transaction(async (tx) => {
    const current = await tx.consultancyBooking.findUnique({
      where: { id: input.bookingId },
      include: { consultant: { select: { name: true } }, user: { select: { email: true } } },
    });
    if (!current) throw new HTTPException(404, { message: "Booking not found" });

    const refundDue =
      current.status === "CONFIRMED" && current.amount > 0 && Boolean(current.providerPaymentId);

    const claimed = await tx.consultancyBooking.updateMany({
      where: {
        id: current.id,
        status: { in: input.by === "ADMIN" ? ["PENDING", "CONFIRMED"] : ["CONFIRMED"] },
      },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: input.by,
        cancellationReason: input.reason,
        refundStatus: refundDue ? "PENDING" : "NOT_REQUIRED",
      },
    });
    if (claimed.count !== 1) {
      throw new HTTPException(409, { message: "This booking can no longer be cancelled." });
    }

    // Free the slot unless another live booking still holds it.
    const stillHeld = await tx.consultancyBooking.count({
      where: { slotId: current.slotId, status: { in: ["CONFIRMED", "COMPLETED"] } },
    });
    if (stillHeld === 0) {
      await tx.consultantSlot.update({ where: { id: current.slotId }, data: { isBooked: false } });
    }
    return { ...current, refundDue };
  });

  void notifyCancellation({
    kind: "Consultation",
    reference: booking.id,
    title: `Consultation with ${booking.consultant.name} on ${booking.date.toISOString().slice(0, 10)} at ${booking.startTime}`,
    customerEmail: booking.userEmail || booking.user.email,
    cancelledBy: input.by,
    reason: input.reason,
    refundDue: booking.refundDue,
  });
}

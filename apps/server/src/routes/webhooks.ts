import { createHmac, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Payment } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { completeBooking, completePayment, revokePurchase } from "../lib/fulfillment.js";
import { cancelConsultation } from "../lib/cancellation.js";
import { getClientIp } from "../lib/rate-limit.js";
import { recordSecurityEvent } from "../lib/security-events.js";

/**
 * Razorpay calls these when money moves, which covers customers who close the
 * page before the browser can confirm, and refunds made in the dashboard.
 * Configure the URL <api>/webhooks/razorpay with the events payment.captured,
 * order.paid and refund.processed, and set RAZORPAY_WEBHOOK_SECRET.
 */
export const webhookRoutes = new Hono();

type RazorpayEvent = {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; amount?: number; amount_refunded?: number; status?: string } };
    refund?: { entity?: { payment_id?: string; amount?: number } };
  };
};

/** The amount Razorpay should report, in paise. */
function expectedPaise(payment: Payment) {
  const storedInPaise = Boolean(payment.courseId || payment.packageId || payment.kitId || payment.lmsSections.length);
  return storedInPaise ? payment.amount : payment.amount * 100;
}

async function handleCaptured(event: RazorpayEvent) {
  const entity = event.payload?.payment?.entity;
  if (!entity?.id || !entity.order_id || entity.status !== "captured") return "ignored";

  const payment = await prisma.payment.findFirst({ where: { providerOrderId: entity.order_id } });
  if (payment) {
    if ((entity.amount ?? 0) < expectedPaise(payment)) return "amount_mismatch";
    return completePayment(payment.id, entity.id);
  }
  const booking = await prisma.consultancyBooking.findFirst({ where: { providerOrderId: entity.order_id } });
  if (booking) {
    if ((entity.amount ?? 0) < booking.amount) return "amount_mismatch";
    return completeBooking(booking.id, entity.id);
  }
  return "unknown_order";
}

async function handleRefund(event: RazorpayEvent) {
  const refund = event.payload?.refund?.entity;
  const paymentId = refund?.payment_id;
  if (!paymentId) return "ignored";
  const refunded = event.payload?.payment?.entity?.amount_refunded ?? refund?.amount ?? 0;
  const done = { refundStatus: "PROCESSED", refundedAt: new Date(), refundNote: "Confirmed by Razorpay" };

  const payment = await prisma.payment.findFirst({ where: { providerPaymentId: paymentId } });
  if (payment) {
    if (refunded < expectedPaise(payment)) return "partial_refund";
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED", ...done } });
    await revokePurchase(payment.id);
    return "refunded";
  }

  const booking = await prisma.consultancyBooking.findFirst({ where: { providerPaymentId: paymentId } });
  if (booking) {
    if (refunded < booking.amount) return "partial_refund";
    if (booking.status === "CONFIRMED") {
      await cancelConsultation({ bookingId: booking.id, by: "ADMIN", reason: "Refunded in Razorpay" });
    }
    await prisma.consultancyBooking.update({ where: { id: booking.id }, data: done });
    return "refunded";
  }
  return "unknown_payment";
}

webhookRoutes.post("/razorpay", async (c) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) throw new HTTPException(503, { message: "Webhook is not configured" });

  // The signature covers the exact bytes received.
  const raw = await c.req.text();
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const given = Buffer.from(c.req.header("x-razorpay-signature") || "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    recordSecurityEvent(c, {
      type: "WEBHOOK_BAD_SIGNATURE",
      severity: "MEDIUM",
      message: "A payment notification with a wrong signature was rejected.",
      dedupeKey: getClientIp(c),
    });
    throw new HTTPException(401, { message: "Invalid signature" });
  }

  let event: RazorpayEvent;
  try {
    event = JSON.parse(raw) as RazorpayEvent;
  } catch {
    throw new HTTPException(400, { message: "Invalid payload" });
  }

  const result =
    event.event === "payment.captured" || event.event === "order.paid"
      ? await handleCaptured(event)
      : event.event === "refund.processed"
        ? await handleRefund(event)
        : "ignored";

  if (result === "amount_mismatch" || result === "partial_refund") {
    recordSecurityEvent(c, {
      type: result === "amount_mismatch" ? "PAYMENT_AMOUNT_MISMATCH" : "PARTIAL_REFUND",
      severity: result === "amount_mismatch" ? "HIGH" : "LOW",
      message: `Razorpay reported ${result.replace("_", " ")} for ${
        event.payload?.payment?.entity?.id || event.payload?.refund?.entity?.payment_id
      }. Review it in the Razorpay dashboard.`,
    });
  }
  return c.json({ received: true, result });
});

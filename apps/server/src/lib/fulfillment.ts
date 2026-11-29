/**
 * What happens once money has arrived. Used by the browser's verification call
 * and by the Razorpay webhook, so each step runs exactly once whichever comes first.
 */
import type { Payment } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { getExpiryDate } from "./courses.js";
import { fulfillToolSubscription } from "./tools.js";
import {
  notifyConsultancyBooking,
  notifyCourseEnrollment,
  notifyKitOrderCreated,
  notifyLmsPaymentCompleted,
  notifyResourceAccess,
} from "./email.js";

export async function grantResourceAccess(
  userId: string,
  resourceScope: "FULL_LIBRARY" | "MODULE" | "FILE" | null | undefined,
  studyMaterialId: string | null | undefined,
  studyMaterialFileId: string | null | undefined,
  paymentId: string
) {
  if (!resourceScope) return;

  const existing = await prisma.resourceAccess.findFirst({
    where: {
      userId,
      scope: resourceScope,
      materialId: studyMaterialId || null,
      fileId: studyMaterialFileId || null,
    },
  });

  if (existing) {
    await prisma.resourceAccess.update({
      where: { id: existing.id },
      data: { paymentId },
    });
  } else {
    await prisma.resourceAccess.create({
      data: {
        userId,
        scope: resourceScope,
        materialId: studyMaterialId || null,
        fileId: studyMaterialFileId || null,
        paymentId,
      },
    });
  }
}

export async function createEnrollments(
  userId: string,
  courseId: string | null | undefined,
  packageId: string | null | undefined,
  paymentId: string
) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: { amount: true, currency: true },
  });

  const courses: Array<{ id: string; title: string; days: number; currency: string; packageTitle?: string }> = [];
  if (courseId) {
    const course = await prisma.course.findUnique({ where: { id: courseId } });
    if (course) courses.push({ id: course.id, title: course.title, days: course.accessDurationDays, currency: course.currency });
  } else if (packageId) {
    const pkg = await prisma.coursePackage.findUnique({
      where: { id: packageId },
      include: { items: { include: { course: true } } },
    });
    for (const item of pkg?.items ?? []) {
      courses.push({ id: item.course.id, title: item.course.title, days: pkg!.accessDurationDays, currency: pkg!.currency, packageTitle: pkg!.title });
    }
  }

  for (const course of courses) {
    const data = {
      status: "ACTIVE" as const,
      expiresAt: getExpiryDate(course.days),
      paymentId,
      ...(packageId ? { packageId } : {}),
    };
    const enrollment = await prisma.enrollment.upsert({
      where: { userId_courseId: { userId, courseId: course.id } },
      create: { userId, courseId: course.id, ...data },
      update: { ...data, purchasedAt: new Date() },
    });

    notifyCourseEnrollment({
      userId,
      enrollmentId: enrollment.id,
      courseTitle: course.title,
      expiresAt: enrollment.expiresAt,
      amount: payment?.amount ?? 0,
      currency: payment?.currency ?? course.currency,
      ...(course.packageTitle ? { packageTitle: course.packageTitle } : {}),
    }).catch((err) => console.error("[payments] Failed to send enrollment email:", err));
  }
}

export function lmsSectionsFor(sections: string[]) {
  return sections.includes("lms_full")
    ? ["lms_repo", "lms_stock", "lms_budget", "lms_logbook", "lms_full"]
    : sections;
}

async function deliver(payment: Payment) {
  if (payment.lmsSections.length > 0) {
    for (const section of lmsSectionsFor(payment.lmsSections)) {
      await prisma.lmsAccess.upsert({
        where: { userId_section: { userId: payment.userId, section } },
        create: { userId: payment.userId, section, grantedBy: "PAYMENT", paymentId: payment.id },
        update: { grantedBy: "PAYMENT", paymentId: payment.id },
      });
    }
    notifyLmsPaymentCompleted({ paymentId: payment.id }).catch((err) =>
      console.error("[lms] Failed to send payment email:", err)
    );
  } else if (payment.toolPlanId) {
    await fulfillToolSubscription(payment.userId, payment.toolPlanId, payment.id);
  } else if (payment.resourceScope) {
    await grantResourceAccess(payment.userId, payment.resourceScope, payment.studyMaterialId, payment.studyMaterialFileId, payment.id);
    notifyResourceAccess({
      userId: payment.userId,
      accessId: payment.id,
      resourceTitle: payment.itemTitle || "Study Material",
      scope: payment.resourceScope,
      amount: payment.amount,
      currency: payment.currency,
    }).catch((err) => console.error("[payments] Failed to send resource access email:", err));
  } else if (payment.kitId) {
    notifyKitOrderCreated(payment.id).catch((err) =>
      console.error("[payments] Failed to notify kit order creation:", err)
    );
  } else {
    await createEnrollments(payment.userId, payment.courseId, payment.packageId, payment.id);
  }
}

/** Mark a payment paid and hand over what was bought. */
export async function completePayment(paymentId: string, providerPaymentId: string) {
  const outcome = await prisma.$transaction(async (tx) => {
    // Claim the payment so that simultaneous confirmations fulfil it only once.
    const claim = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "COMPLETED", providerPaymentId, completedAt: new Date() },
    });
    if (claim.count !== 1) return { result: "already" as const, payment: null };
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });

    if (payment.kitId) {
      const stock = await tx.researchKit.updateMany({
        where: { id: payment.kitId, stock: { gte: payment.quantity } },
        data: { stock: { decrement: payment.quantity } },
      });
      if (stock.count !== 1) {
        // The money has arrived but the kit sold out: record a refund due.
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            fulfillmentStatus: "CANCELLED",
            cancelledAt: new Date(),
            cancelledBy: "ADMIN",
            cancellationReason: "Out of stock when payment completed",
            refundStatus: "PENDING",
          },
        });
        await tx.kitOrderEvent.create({
          data: { paymentId: payment.id, status: "CANCELLED", note: "Out of stock when payment completed" },
        });
        return { result: "out_of_stock" as const, payment };
      }
      await tx.kitOrderEvent.create({
        data: { paymentId: payment.id, status: payment.fulfillmentStatus || "PROCESSING" },
      });
    }
    return { result: "completed" as const, payment };
  });

  if (outcome.result === "completed") await deliver(outcome.payment!);
  return outcome.result;
}

/** Confirm a paid consultation and take its slot. */
export async function completeBooking(bookingId: string, providerPaymentId: string) {
  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.consultancyBooking.updateMany({
      where: { id: bookingId, status: "PENDING" },
      data: { status: "CONFIRMED", providerPaymentId },
    });
    if (claim.count !== 1) return "already" as const;
    const booking = await tx.consultancyBooking.findUniqueOrThrow({ where: { id: bookingId } });
    const slot = await tx.consultantSlot.updateMany({
      where: { id: booking.slotId, isBooked: false },
      data: { isBooked: true },
    });
    if (slot.count === 1) return "completed" as const;
    // Someone else paid for the slot first: keep the payment on record as a
    // cancelled booking that is owed a refund.
    await tx.consultancyBooking.update({
      where: { id: bookingId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: "ADMIN",
        cancellationReason: "Slot was taken before payment completed",
        refundStatus: "PENDING",
      },
    });
    return "slot_taken" as const;
  });

  if (result === "completed") {
    notifyConsultancyBooking(bookingId).catch((err) =>
      console.error("[consultancy] Failed to send booking confirmation email:", err)
    );
  }
  return result;
}

/** Withdraw anything granted by a payment that has been refunded in full. */
export async function revokePurchase(paymentId: string) {
  await prisma.$transaction([
    prisma.enrollment.updateMany({ where: { paymentId }, data: { status: "EXPIRED", expiresAt: new Date() } }),
    prisma.lmsAccess.deleteMany({ where: { paymentId } }),
    prisma.resourceAccess.deleteMany({ where: { paymentId } }),
    prisma.userToolSubscription.updateMany({ where: { paymentId }, data: { status: "REVOKED" } }),
  ]);
}

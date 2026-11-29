import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { checkPrerequisitesMet } from "../lib/courses.js";
import {
  createRazorpayOrder,
  verifyRazorpaySignature,
  getRazorpayKeyId,
  isRazorpayConfigured,
} from "../lib/razorpay.js";
import { resolveKitImageUrl } from "../lib/kits.js";
import { notifyKitOrderCreated, notifyResourceAccess } from "../lib/email.js";
import { priceDocumentService } from "../lib/doc-services.js";
import { canCustomerCancelKit, cancelKitOrder, normalizeReason } from "../lib/cancellation.js";
import { rateLimit } from "../lib/rate-limit.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { fulfillToolSubscription } from "../lib/tools.js";
import { completePayment, createEnrollments, grantResourceAccess } from "../lib/fulfillment.js";

export const paymentsRoutes = new Hono<{ Variables: AuthVariables }>();

const kitOrderInclude = {
  kit: { select: { id: true, title: true, imageStorageKey: true } },
  kitOrderEvents: { orderBy: { createdAt: "asc" as const } },
} as const;

type KitOrderPayload = Prisma.PaymentGetPayload<{ include: typeof kitOrderInclude }>;

function serializeKitOrder(order: KitOrderPayload, apiBaseUrl: string) {
  const fulfillmentStatus = order.fulfillmentStatus || "PROCESSING";
  const events = order.kitOrderEvents.length > 0
    ? order.kitOrderEvents
    : [{
        id: `${order.id}-processing`,
        status: fulfillmentStatus,
        note: "Order received and being prepared.",
        location: null,
        createdAt: order.createdAt,
      }];

  return {
    id: order.id,
    createdAt: order.createdAt.toISOString(),
    completedAt: order.completedAt?.toISOString() || null,
    amount: order.amount,
    currency: order.currency,
    quantity: order.quantity,
    itemTitle: order.itemTitle || order.kit?.title || "Research kit",
    imageUrl: order.kit
      ? resolveKitImageUrl(order.kit.imageStorageKey, apiBaseUrl)
      : null,
    paymentStatus: order.status,
    fulfillmentStatus,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerPhone: order.customerPhone,
    shippingAddress: order.shippingAddress,
    carrier: order.carrier,
    trackingNumber: order.trackingNumber,
    estimatedDeliveryAt: order.estimatedDeliveryAt?.toISOString() || null,
    shippedAt: order.shippedAt?.toISOString() || null,
    deliveredAt: order.deliveredAt?.toISOString() || null,
    canCancel: canCustomerCancelKit(order),
    cancelledAt: order.cancelledAt?.toISOString() || null,
    cancelledBy: order.cancelledBy,
    cancellationReason: order.cancellationReason,
    refundStatus: order.refundStatus,
    refundedAt: order.refundedAt?.toISOString() || null,
    events: events.map((event) => ({
      id: event.id,
      status: event.status,
      note: event.note,
      location: event.location,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

paymentsRoutes.get("/kits", requireAuth, async (c) => {
  const orders = await prisma.payment.findMany({
    where: {
      userId: c.get("user").sub,
      OR: [{ kitId: { not: null } }, { itemTitle: { not: null } }],
    },
    orderBy: { createdAt: "desc" },
    include: kitOrderInclude,
  });
  const apiBaseUrl = (() => {
    const url = new URL(c.req.url);
    return `${url.protocol}//${url.host}`;
  })();
  return c.json({ orders: orders.map((order) => serializeKitOrder(order, apiBaseUrl)) });
});

paymentsRoutes.get("/kits/:id", requireAuth, async (c) => {
  const order = await prisma.payment.findFirst({
    where: {
      id: c.req.param("id"),
      userId: c.get("user").sub,
      OR: [{ kitId: { not: null } }, { itemTitle: { not: null } }],
    },
    include: kitOrderInclude,
  });
  if (!order) throw new HTTPException(404, { message: "Order not found" });
  const url = new URL(c.req.url);
  return c.json({ order: serializeKitOrder(order, `${url.protocol}//${url.host}`) });
});

paymentsRoutes.post("/kits/:id/cancel", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const body = (await c.req.json().catch(() => ({}))) as { reason?: string };

  // Ownership first, so one customer can never cancel another's order.
  const owned = await prisma.payment.findFirst({
    where: { id: c.req.param("id"), userId, kitId: { not: null } },
    select: { id: true },
  });
  if (!owned) throw new HTTPException(404, { message: "Order not found" });

  await cancelKitOrder({
    paymentId: owned.id,
    by: "USER",
    actorId: userId,
    reason: normalizeReason(body.reason),
  });

  const order = await prisma.payment.findUniqueOrThrow({
    where: { id: owned.id },
    include: kitOrderInclude,
  });
  const url = new URL(c.req.url);
  return c.json({ order: serializeKitOrder(order, `${url.protocol}//${url.host}`) });
});

import { getResourceLibrarySetting } from "../lib/study-materials.js";

// Buying requires an account: guest checkout created accounts for unproven
// addresses and revealed which emails were registered.
paymentsRoutes.post("/create-order", requireAuth, async (c) => {
  const userId = c.get("user").sub;

  const {
    courseId,
    packageId,
    kitId,
    resourceScope,
    studyMaterialId,
    studyMaterialFileId,
    quantity,
    customerName,
    customerEmail,
    customerPhone,
    shippingAddress,
    docServiceTitle,
    docQuantity,
    docRate,
    toolPlanId,
  } = await c.req.json<{
    courseId?: string;
    packageId?: string;
    kitId?: string;
    resourceScope?: "FULL_LIBRARY" | "MODULE" | "FILE";
    studyMaterialId?: string;
    studyMaterialFileId?: string;
    quantity?: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    shippingAddress?: string;
    docServiceTitle?: string;
    docQuantity?: number;
    docRate?: number;
    toolPlanId?: string;
  }>();

  const targetCount = [courseId, packageId, kitId, resourceScope, docServiceTitle, toolPlanId].filter(Boolean).length;
  if (targetCount === 0) {
    throw new HTTPException(400, { message: "courseId, packageId, kitId, resourceScope, docServiceTitle, or toolPlanId required" });
  }
  if (targetCount > 1) {
    throw new HTTPException(400, { message: "Provide only one purchase target" });
  }

  if (toolPlanId && !userId) {
    throw new HTTPException(401, { message: "Please login to subscribe to Tools" });
  }

  await rateLimit(`create-order:${userId}`, 30, 15 * 60 * 1000);

  let amount = 0;
  let currency = "INR";
  let title = "";
  let kitQuantity = 1;

  if (toolPlanId) {
    const plan = await prisma.toolSubscriptionPlan.findFirst({
      where: { id: toolPlanId, published: true },
    });
    if (!plan) throw new HTTPException(404, { message: "Subscription plan not found" });

    const now = new Date();
    const isOfferActive =
      plan.offerEnabled &&
      plan.offerPrice !== null &&
      (!plan.offerStartsAt || plan.offerStartsAt <= now) &&
      (!plan.offerEndsAt || plan.offerEndsAt >= now);

    amount = isOfferActive && plan.offerPrice !== null ? plan.offerPrice : plan.regularPrice;
    currency = plan.currency || "INR";
    title = `Tools Unlimited - ${plan.name}`;
  } else if (docServiceTitle) {
    const priced = priceDocumentService(docServiceTitle, docQuantity, docRate);
    amount = priced.amountRupees;
    currency = "INR";
    title = priced.title;
  } else if (courseId) {
    const course = await prisma.course.findFirst({
      where: { id: courseId, published: true },
      include: { prerequisites: true },
    });
    if (!course) throw new HTTPException(404, { message: "Course not found" });

    const prereqIds = course.prerequisites.map((p) => p.prerequisiteCourseId);
    const met = await checkPrerequisitesMet(userId, prereqIds, prisma);
    if (!met) {
      throw new HTTPException(403, { message: "Prerequisite courses must be completed first" });
    }

    const existing = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (existing && existing.status !== "EXPIRED") {
      throw new HTTPException(400, { message: "Already enrolled in this course" });
    }

    amount = course.price;
    currency = course.currency;
    title = course.title;
  } else if (packageId) {
    const pkg = await prisma.coursePackage.findFirst({
      where: { id: packageId!, published: true },
      include: { items: true },
    });
    if (!pkg) throw new HTTPException(404, { message: "Package not found" });
    amount = pkg.price;
    currency = pkg.currency;
    title = pkg.title;
  } else if (resourceScope) {
    if (resourceScope === "FULL_LIBRARY") {
      const setting = await getResourceLibrarySetting();
      amount = setting.price;
      currency = setting.currency || "INR";
      title = "Resource Library - Full Access";
    } else if (resourceScope === "MODULE") {
      if (!studyMaterialId) {
        throw new HTTPException(400, { message: "studyMaterialId is required for MODULE scope" });
      }
      const material = await prisma.studyMaterial.findUnique({
        where: { id: studyMaterialId },
      });
      if (!material) throw new HTTPException(404, { message: "Resource module not found" });
      amount = material.price;
      title = `Resource Module - ${material.title}`;
    } else if (resourceScope === "FILE") {
      if (!studyMaterialFileId) {
        throw new HTTPException(400, { message: "studyMaterialFileId is required for FILE scope" });
      }
      const file = await prisma.studyMaterialFile.findUnique({
        where: { id: studyMaterialFileId },
      });
      if (!file) throw new HTTPException(404, { message: "Resource file not found" });
      amount = file.price;
      title = `Resource File - ${file.fileName}`;
    } else {
      throw new HTTPException(400, { message: "Invalid resourceScope" });
    }
  } else {
    const kit = await prisma.researchKit.findFirst({
      where: { id: kitId!, published: true },
    });
    if (!kit) throw new HTTPException(404, { message: "Kit not found" });
    if (kit.stock <= 0) throw new HTTPException(409, { message: "Kit is out of stock" });
    kitQuantity = quantity ?? 1;
    if (!Number.isInteger(kitQuantity) || kitQuantity < 1) {
      throw new HTTPException(400, { message: "Quantity must be a positive integer" });
    }
    if (kitQuantity > kit.stock) {
      throw new HTTPException(409, { message: "Requested quantity exceeds available stock" });
    }

    const normalizedCustomerName = customerName?.trim();
    const normalizedCustomerEmail = customerEmail?.trim().toLowerCase();
    const normalizedCustomerPhone = customerPhone?.trim();
    const normalizedShippingAddress = shippingAddress?.trim();
    if (
      !normalizedCustomerName ||
      !normalizedCustomerEmail ||
      !normalizedCustomerPhone ||
      !normalizedShippingAddress
    ) {
      throw new HTTPException(400, { message: "Customer and shipping details are required" });
    }
    if (!/^\S+@\S+\.\S+$/.test(normalizedCustomerEmail)) {
      throw new HTTPException(400, { message: "A valid email address is required" });
    }
    if (!/^[+()\d\s-]{7,20}$/.test(normalizedCustomerPhone)) {
      throw new HTTPException(400, { message: "A valid phone number is required" });
    }
    if (normalizedShippingAddress.length < 10) {
      throw new HTTPException(400, { message: "A complete shipping address is required" });
    }

    amount = kit.price * kitQuantity;
    title = kit.title;
  }

  if (amount <= 0) {
    const payment = await prisma.$transaction(async (transaction) => {
      const createdPayment = await transaction.payment.create({
        data: {
          userId,
          courseId: courseId || null,
          packageId: packageId || null,
          kitId: kitId || null,
          studyMaterialId: studyMaterialId || null,
          studyMaterialFileId: studyMaterialFileId || null,
          toolPlanId: toolPlanId || null,
          resourceScope: resourceScope || null,
          quantity: kitQuantity,
          customerName: customerName?.trim() || null,
          customerEmail: customerEmail?.trim().toLowerCase() || null,
          customerPhone: customerPhone?.trim() || null,
          shippingAddress: shippingAddress?.trim() || null,
          itemTitle: kitId || resourceScope || docServiceTitle || toolPlanId ? title : null,
          unitAmount: kitId || resourceScope || docServiceTitle || toolPlanId ? amount : null,
          fulfillmentStatus: kitId || docServiceTitle ? "PROCESSING" : null,
          amount: 0,
          currency,
          provider: "MANUAL",
          status: "COMPLETED",
          completedAt: new Date(),
        },
      });

      if (kitId) {
        const stockUpdate = await transaction.researchKit.updateMany({
          where: { id: kitId, stock: { gte: kitQuantity } },
          data: { stock: { decrement: kitQuantity } },
        });
        if (stockUpdate.count !== 1) {
          throw new HTTPException(409, { message: "Kit is out of stock" });
        }
        await transaction.kitOrderEvent.create({
          data: { paymentId: createdPayment.id, status: "PROCESSING" },
        });
      }

      return createdPayment;
    });

    if (toolPlanId) {
      await fulfillToolSubscription(userId, toolPlanId, payment.id);
    } else if (resourceScope) {
      await grantResourceAccess(userId, resourceScope, studyMaterialId, studyMaterialFileId, payment.id);
      notifyResourceAccess({
        userId,
        accessId: payment.id,
        resourceTitle: title,
        scope: resourceScope,
        amount: payment.amount,
        currency: payment.currency,
      }).catch((err) => console.error("[payments] Failed to send resource access email:", err));
    } else if (!kitId) {
      await createEnrollments(userId, courseId, packageId, payment.id);
    } else {
      notifyKitOrderCreated(payment.id).catch((err) =>
        console.error("[payments] Failed to notify kit order creation:", err)
      );
    }
    return c.json({ free: true, paymentId: payment.id });
  }

  if (!isRazorpayConfigured()) {
    throw new HTTPException(503, { message: "Payment gateway not configured" });
  }

  const payment = await prisma.payment.create({
    data: {
      userId,
      courseId: courseId || null,
      packageId: packageId || null,
      kitId: kitId || null,
      studyMaterialId: studyMaterialId || null,
      studyMaterialFileId: studyMaterialFileId || null,
      toolPlanId: toolPlanId || null,
      resourceScope: resourceScope || null,
      quantity: kitQuantity,
      customerName: customerName?.trim() || null,
      customerEmail: customerEmail?.trim().toLowerCase() || null,
      customerPhone: customerPhone?.trim() || null,
      shippingAddress: shippingAddress?.trim() || null,
      itemTitle: kitId || resourceScope || docServiceTitle || toolPlanId ? title : null,
      unitAmount: kitId || resourceScope || docServiceTitle || toolPlanId ? (kitQuantity > 0 ? amount / kitQuantity : amount) : null,
      fulfillmentStatus: kitId || docServiceTitle ? "PROCESSING" : null,
      amount,
      currency,
      provider: "RAZORPAY",
      status: "PENDING",
    },
  });

  // Course, package and kit prices are stored in paise; tool plans, resources
  // and document services are stored in rupees.
  const storedInPaise = Boolean(courseId || packageId || kitId);
  const order = await createRazorpayOrder({
    amount: storedInPaise ? amount / 100 : amount,
    currency,
    receipt: payment.id,
    notes: {
      userId,
      courseId: courseId || "",
      packageId: packageId || "",
      kitId: kitId || "",
      resourceScope: resourceScope || "",
      toolPlanId: toolPlanId || "",
      title,
    },
  });

  await prisma.payment.update({
    where: { id: payment.id },
    data: { providerOrderId: order.id },
  });

  return c.json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId: getRazorpayKeyId(),
    paymentId: payment.id,
  });
});

paymentsRoutes.post("/verify", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    paymentId,
  } = await c.req.json<{
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    paymentId: string;
  }>();

  const payment = await prisma.payment.findFirst({ where: { id: paymentId, userId } });

  if (!payment) throw new HTTPException(404, { message: "Payment not found" });
  if (payment.status === "REFUNDED" || payment.fulfillmentStatus === "CANCELLED") {
    throw new HTTPException(409, { message: "This order has been cancelled or refunded." });
  }
  if (payment.status === "COMPLETED") {
    return c.json({ success: true, alreadyCompleted: true });
  }

  // The signature only proves that *some* order was paid, so it must be the
  // order created for this exact payment record.
  if (!payment.providerOrderId || payment.providerOrderId !== razorpay_order_id) {
    throw new HTTPException(400, { message: "Order ID mismatch" });
  }

  const valid = verifyRazorpaySignature(
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  );

  if (!valid) {
    if (payment.status === "PENDING") {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED" },
      });
    }
    throw new HTTPException(400, { message: "Payment verification failed" });
  }

  const result = await completePayment(payment.id, razorpay_payment_id);
  if (result === "out_of_stock") {
    throw new HTTPException(409, { message: "Kit is out of stock. Your payment will be refunded." });
  }
  return c.json({ success: true, ...(result === "already" ? { alreadyCompleted: true } : {}) });
});

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { prisma } from "../lib/prisma.js";
import {
  createRazorpayOrder,
  verifyRazorpaySignature,
  getRazorpayKeyId,
  isRazorpayConfigured,
} from "../lib/razorpay.js";
import { notifyLmsPaymentCompleted } from "../lib/email.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { effectiveRole } from "../lib/request-context.js";
import { sectionsSharedWith } from "../lib/entitlements.js";
import { completePayment, lmsSectionsFor } from "../lib/fulfillment.js";
import {
  buildLmsSettingsUpdate,
  DEFAULT_LMS_MASTER_TABS,
  getOrCreateLmsSettings,
  readLocalLmsBannerImage,
  serializeLmsSettings,
  type UpdateLmsSettingsInput,
} from "../lib/lms-master.js";

export const lmsRoutes = new Hono<{ Variables: AuthVariables }>();

// ─── Public / Auth User Endpoints ──────────────────────────────────────────

// GET /api/lms/settings - Fetch current LMS pricing, bundle discounts & master page config
lmsRoutes.get("/settings", async (c) => {
  const settings = await getOrCreateLmsSettings();
  return c.json({
    settings: serializeLmsSettings(settings, true),
  });
});

// GET /api/lms/banner-image/:filename - Serve locally stored LMS banner image fallback
lmsRoutes.get("/banner-image/:filename", async (c) => {
  const filename = c.req.param("filename");
  try {
    const { data, contentType } = await readLocalLmsBannerImage(filename);
    return new Response(data, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    throw new HTTPException(404, { message: "Banner image not found" });
  }
});

// PUT /api/lms/settings - Admin endpoint to update LMS prices, discounts, banner & tabs
lmsRoutes.put("/settings", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });

  if (!user || effectiveRole(user) !== "ADMIN") {
    throw new HTTPException(403, { message: "Admin privileges required to update LMS settings" });
  }

  const body = await c.req.json<UpdateLmsSettingsInput>();

  if (!body) {
    throw new HTTPException(400, { message: "Invalid request payload" });
  }

  await getOrCreateLmsSettings();
  const updateData = buildLmsSettingsUpdate(body);

  const updated = await prisma.lmsSetting.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      repoPrice: body.repoPrice ?? 149900,
      stockPrice: body.stockPrice ?? 149900,
      budgetPrice: body.budgetPrice ?? 149900,
      logbookPrice: body.logbookPrice ?? 199900,
      twoSectionDiscountPct: body.twoSectionDiscountPct ?? 15,
      threeSectionDiscountPct: body.threeSectionDiscountPct ?? 25,
      fullAccessPrice: body.fullAccessPrice ?? 399900,
      currency: body.currency ?? "INR",
      masterTabs: DEFAULT_LMS_MASTER_TABS,
      ...updateData,
    },
    update: updateData,
  });

  return c.json({
    success: true,
    settings: serializeLmsSettings(updated, true),
  });
});

// GET /api/lms/access - Fetch logged-in user's unlocked LMS sections
lmsRoutes.get("/access", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });

  // ADMIN gets full access to all sections automatically
  if (user && effectiveRole(user) === "ADMIN") {
    return c.json({
      isAdmin: true,
      hasFullAccess: true,
      sections: ["lms_repo", "lms_stock", "lms_budget", "lms_logbook", "lms_access", "lms_full"],
    });
  }

  const userAccesses = await prisma.lmsAccess.findMany({
    where: { userId },
  });

  const sectionKeys = new Set<string>();
  // Free section for all authenticated users
  sectionKeys.add("lms_access");

  for (const acc of userAccesses) {
    if (acc.expiresAt && acc.expiresAt < new Date()) continue; // expired check
    if (acc.section === "lms_full") {
      sectionKeys.add("lms_repo");
      sectionKeys.add("lms_stock");
      sectionKeys.add("lms_budget");
      sectionKeys.add("lms_logbook");
      sectionKeys.add("lms_full");
    } else {
      sectionKeys.add(acc.section);
    }
  }

  const ownSections = Array.from(sectionKeys);
  const hasFullAccess =
    ownSections.includes("lms_full") ||
    (ownSections.includes("lms_repo") &&
      ownSections.includes("lms_stock") &&
      ownSections.includes("lms_budget") &&
      ownSections.includes("lms_logbook"));
  const sectionsList = Array.from(new Set([...ownSections, ...(await sectionsSharedWith(userId))]));

  return c.json({
    isAdmin: false,
    hasFullAccess,
    sections: sectionsList,
  });
});

// Helper for price calculation given requested sections
export function calculateLmsPrice(
  sections: string[],
  settings: {
    repoPrice: number;
    stockPrice: number;
    budgetPrice: number;
    logbookPrice: number;
    twoSectionDiscountPct: number;
    threeSectionDiscountPct: number;
    fullAccessPrice: number;
  }
) {
  // Only real, priced sections may count towards a bundle discount.
  const purchasable = new Set(["lms_repo", "lms_stock", "lms_budget", "lms_logbook", "lms_full"]);
  const uniqueSections = Array.from(new Set(sections)).filter((s) =>
    purchasable.has(s)
  );

  if (uniqueSections.includes("lms_full") || uniqueSections.length >= 4) {
    return {
      finalAmount: settings.fullAccessPrice,
      originalAmount:
        settings.repoPrice +
        settings.stockPrice +
        settings.budgetPrice +
        settings.logbookPrice,
      discountPct: Math.round(
        (1 -
          settings.fullAccessPrice /
            (settings.repoPrice +
              settings.stockPrice +
              settings.budgetPrice +
              settings.logbookPrice)) *
          100
      ),
      isFullPass: true,
      selectedSections: ["lms_repo", "lms_stock", "lms_budget", "lms_logbook"],
    };
  }

  if (uniqueSections.length === 0) {
    return { finalAmount: 0, originalAmount: 0, discountPct: 0, isFullPass: false, selectedSections: [] };
  }

  const sectionPrices: Record<string, number> = {
    lms_repo: settings.repoPrice,
    lms_stock: settings.stockPrice,
    lms_budget: settings.budgetPrice,
    lms_logbook: settings.logbookPrice,
  };

  let rawTotal = 0;
  for (const s of uniqueSections) {
    rawTotal += sectionPrices[s] || 0;
  }

  let discountPct = 0;
  if (uniqueSections.length === 2) {
    discountPct = settings.twoSectionDiscountPct;
  } else if (uniqueSections.length === 3) {
    discountPct = settings.threeSectionDiscountPct;
  }

  const finalAmount = Math.round(rawTotal * (1 - discountPct / 100));

  return {
    finalAmount,
    originalAmount: rawTotal,
    discountPct,
    isFullPass: false,
    selectedSections: uniqueSections,
  };
}

// POST /api/lms/create-order - Initiate order for selected section bundle
lmsRoutes.post("/create-order", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HTTPException(404, { message: "User not found" });

  const body = await c.req.json<{
    sections?: string[];
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }>();

  if (!body.sections || !Array.isArray(body.sections) || body.sections.length === 0) {
    throw new HTTPException(400, { message: "At least one section must be selected." });
  }

  const settings = await getOrCreateLmsSettings();
  const pricing = calculateLmsPrice(body.sections, settings);

  if (pricing.finalAmount <= 0) {
    throw new HTTPException(400, { message: "Invalid section selection or price." });
  }

  const customerName = body.customerName || user.name || "Customer";
  const customerEmail = body.customerEmail || user.email;
  const customerPhone = body.customerPhone || "";

  // Free auto-completion is for local development only and must be opted into,
  // so a missing payment key can never hand out paid access.
  if (!isRazorpayConfigured()) {
    if (process.env.ALLOW_DEV_PAYMENTS !== "true" || process.env.NODE_ENV === "production") {
      throw new HTTPException(503, { message: "Payment gateway not configured" });
    }
    const payment = await prisma.payment.create({
      data: {
        userId,
        amount: pricing.finalAmount,
        currency: settings.currency,
        status: "COMPLETED",
        completedAt: new Date(),
        customerName,
        customerEmail,
        customerPhone,
        itemTitle: pricing.isFullPass
          ? "Full LMS Pass"
          : `LMS Sections: ${pricing.selectedSections.join(", ")}`,
        lmsSections: pricing.isFullPass ? ["lms_full"] : pricing.selectedSections,
      },
    });

    const targetSections = pricing.isFullPass
      ? ["lms_repo", "lms_stock", "lms_budget", "lms_logbook", "lms_full"]
      : pricing.selectedSections;

    for (const sec of targetSections) {
      await prisma.lmsAccess.upsert({
        where: { userId_section: { userId, section: sec } },
        create: { userId, section: sec, grantedBy: "PAYMENT", paymentId: payment.id },
        update: { grantedBy: "PAYMENT", paymentId: payment.id },
      });
    }

    notifyLmsPaymentCompleted({ paymentId: payment.id }).catch((err) =>
      console.error("[lms] Dev payment email error:", err)
    );

    return c.json({
      isDevMode: true,
      completed: true,
      paymentId: payment.id,
      message: "Payment auto-completed in dev mode!",
    });
  }

  // Create Razorpay Order
  const itemTitle = pricing.isFullPass
    ? "Full LMS Pass"
    : `LMS Sections (${pricing.selectedSections.length})`;

  const razorpayOrder = await createRazorpayOrder({
    amount: pricing.finalAmount / 100,
    currency: settings.currency,
    receipt: `lms_${Date.now().toString().slice(-8)}`,
    notes: {
      userId,
      type: "LMS_SECTION_PURCHASE",
      sections: (pricing.isFullPass ? ["lms_full"] : pricing.selectedSections).join(","),
    },
  });

  const payment = await prisma.payment.create({
    data: {
      userId,
      amount: pricing.finalAmount,
      currency: settings.currency,
      provider: "RAZORPAY",
      providerOrderId: razorpayOrder.id,
      status: "PENDING",
      customerName,
      customerEmail,
      customerPhone,
      itemTitle,
      lmsSections: pricing.isFullPass ? ["lms_full"] : pricing.selectedSections,
    },
  });

  return c.json({
    orderId: razorpayOrder.id,
    amount: razorpayOrder.amount,
    currency: settings.currency,
    keyId: getRazorpayKeyId(),
    paymentId: payment.id,
    itemTitle,
    customerName,
    customerEmail,
    customerPhone,
  });
});

// POST /api/lms/verify-payment - Verify Razorpay payment and grant section access
lmsRoutes.post("/verify-payment", requireAuth, async (c) => {
  const userId = c.get("user").sub;
  const body = await c.req.json<{
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }>();

  if (!body.razorpay_order_id || !body.razorpay_payment_id || !body.razorpay_signature) {
    throw new HTTPException(400, { message: "Missing Razorpay verification parameters" });
  }

  const isValid = verifyRazorpaySignature(
    body.razorpay_order_id,
    body.razorpay_payment_id,
    body.razorpay_signature
  );

  if (!isValid) {
    throw new HTTPException(400, { message: "Payment verification failed. Invalid signature." });
  }

  const payment = await prisma.payment.findFirst({
    where: { providerOrderId: body.razorpay_order_id, userId },
  });

  if (!payment) {
    throw new HTTPException(404, { message: "Matching payment record not found." });
  }
  if (payment.status === "REFUNDED") {
    throw new HTTPException(409, { message: "This payment has been refunded." });
  }

  await completePayment(payment.id, body.razorpay_payment_id);
  const sectionsToGrant = lmsSectionsFor(payment.lmsSections);

  return c.json({
    success: true,
    message: "Payment verified successfully! Access granted.",
    unlockedSections: sectionsToGrant,
  });
});

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Designation } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { publicUserSelect, toPublicUser } from "../lib/user.js";
import { requireAuth, type AuthVariables } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { revokeUserSessions } from "../lib/session.js";
import { recordSecurityEvent } from "../lib/security-events.js";

type UpdateUserBody = {
  role?: "USER" | "ADMIN";
};

export const adminRoutes = new Hono<{ Variables: AuthVariables }>();

adminRoutes.use("*", requireAuth, requireAdmin);

adminRoutes.get("/stats", async (c) => {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    googleUsers,
    recentSignups,
    adminUsers,
    userDesignationsRaw,
    recentUsers,
    totalMaterials,
    totalFiles,
    fileStorageSum,
    materialCategoriesRaw,
    recentMaterials,
    totalKits,
    publishedKits,
    draftKits,
    kitCategoriesRaw,
    recentKits,
    totalCourses,
    publishedCourses,
    draftCourses,
    totalModules,
    totalPackages,
    publishedPackages,
    courseCategoriesRaw,
    recentCourses,
    totalEnrollments,
    activeEnrollments,
    completedEnrollments,
    expiredEnrollments,
    totalCertificates,
    recentEnrollments,
    recentCertificates,
    totalPayments,
    completedPayments,
    pendingPayments,
    failedPayments,
    revenueAggregate,
    recentPayments,
    recentConsultancyBookings,
  ] = await Promise.all([
    // User stats & breakdown
    prisma.user.count(),
    prisma.user.count({ where: { googleId: { not: null } } }),
    prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.user.groupBy({
      by: ["designation"],
      _count: { designation: true },
      where: { designation: { not: null } },
    }),
    prisma.user.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      select: adminUserSelect,
    }),

    // Material (Library) stats
    prisma.studyMaterial.count(),
    prisma.studyMaterialFile.count(),
    prisma.studyMaterialFile.aggregate({
      _sum: { fileSize: true },
    }),
    prisma.studyMaterial.groupBy({
      by: ["category"],
      _count: { category: true },
      where: { category: { not: null } },
    }),
    prisma.studyMaterial.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      include: { files: true },
    }),

    // Kit stats
    prisma.researchKit.count(),
    prisma.researchKit.count({ where: { published: true } }),
    prisma.researchKit.count({ where: { published: false } }),
    prisma.researchKit.groupBy({
      by: ["category"],
      _count: { category: true },
    }),
    prisma.researchKit.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
    }),

    // Course & Package stats
    prisma.course.count(),
    prisma.course.count({ where: { published: true } }),
    prisma.course.count({ where: { published: false } }),
    prisma.courseModule.count(),
    prisma.coursePackage.count(),
    prisma.coursePackage.count({ where: { published: true } }),
    prisma.course.groupBy({
      by: ["category"],
      _count: { category: true },
      where: { category: { not: null } },
    }),
    prisma.course.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      include: {
        modules: { select: { id: true, title: true, contentType: true } },
        _count: { select: { enrollments: true } },
      },
    }),

    // Enrollment & Certificate stats
    prisma.enrollment.count(),
    prisma.enrollment.count({ where: { status: "ACTIVE" } }),
    prisma.enrollment.count({ where: { status: "COMPLETED" } }),
    prisma.enrollment.count({ where: { status: "EXPIRED" } }),
    prisma.certificate.count(),
    prisma.enrollment.findMany({
      take: 10,
      orderBy: { purchasedAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        course: { select: { id: true, title: true } },
        package: { select: { id: true, title: true } },
      },
    }),
    prisma.certificate.findMany({
      take: 10,
      orderBy: { issuedAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        course: { select: { id: true, title: true } },
      },
    }),

    // Payment stats
    prisma.payment.count(),
    prisma.payment.count({ where: { status: "COMPLETED" } }),
    prisma.payment.count({ where: { status: "PENDING" } }),
    prisma.payment.count({ where: { status: "FAILED" } }),
    prisma.payment.aggregate({
      _sum: { amount: true },
      where: { status: "COMPLETED" },
    }),
    prisma.payment.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        course: { select: { id: true, title: true } },
        package: { select: { id: true, title: true } },
      },
    }),
    prisma.consultancyBooking.findMany({
      take: 10,
      orderBy: { createdAt: "desc" },
      where: { status: { in: ["CONFIRMED", "COMPLETED"] } },
      include: {
        user: { select: { id: true, name: true, email: true } },
        consultant: { select: { id: true, name: true } },
      },
    }),
  ]);

  const userDesignations = userDesignationsRaw.map((item) => ({
    designation: item.designation,
    count: item._count.designation,
  }));

  const materialCategories = materialCategoriesRaw.map((item) => ({
    category: item.category,
    count: item._count.category,
  }));

  const kitCategories = kitCategoriesRaw.map((item) => ({
    category: item.category,
    count: item._count.category,
  }));

  const courseCategories = courseCategoriesRaw.map((item) => ({
    category: item.category,
    count: item._count.category,
  }));

  return c.json({
    stats: {
      // Legacy top-level mapping for backwards compatibility
      totalUsers,
      emailUsers: totalUsers - googleUsers,
      googleUsers,
      recentSignups,
      adminUsers,

      users: {
        total: totalUsers,
        email: totalUsers - googleUsers,
        google: googleUsers,
        admin: adminUsers,
        recentSignups,
      },
      materials: {
        total: totalMaterials,
        totalFiles,
        totalStorageBytes: fileStorageSum._sum.fileSize || 0,
      },
      kits: {
        total: totalKits,
        published: publishedKits,
        draft: draftKits,
      },
      courses: {
        total: totalCourses,
        published: publishedCourses,
        draft: draftCourses,
        totalModules,
      },
      packages: {
        total: totalPackages,
        published: publishedPackages,
      },
      enrollments: {
        total: totalEnrollments,
        active: activeEnrollments,
        completed: completedEnrollments,
        expired: expiredEnrollments,
      },
      certificates: {
        total: totalCertificates,
      },
      payments: {
        total: totalPayments,
        completed: completedPayments,
        pending: pendingPayments,
        failed: failedPayments,
        totalRevenue: revenueAggregate._sum.amount || 0,
      },
    },
    breakdowns: {
      userDesignations,
      materialCategories,
      kitCategories,
      courseCategories,
    },
    recent: {
      users: recentUsers.map(toAdminUser),
      materials: recentMaterials,
      kits: recentKits,
      courses: recentCourses,
      enrollments: recentEnrollments,
      certificates: recentCertificates,
      payments: recentPayments,
      consultancyBookings: recentConsultancyBookings,
    },
  });
});


const adminUserSelect = {
  ...publicUserSelect,
  googleId: true,
  passwordHash: true,
  updatedAt: true,
} as const;

type AdminUserRecord = {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  designation: Designation | null;
  role: "USER" | "ADMIN";
  createdAt: Date;
  updatedAt: Date;
  googleId: string | null;
  passwordHash: string | null;
};

function toAdminUser(user: AdminUserRecord) {
  return {
    ...toPublicUser(user),
    authProvider: user.googleId ? ("google" as const) : ("email" as const),
    hasPassword: Boolean(user.passwordHash),
    updatedAt: user.updatedAt.toISOString(),
  };
}

adminRoutes.get("/users", async (c) => {
  const users = await prisma.user.findMany({
    select: adminUserSelect,
    orderBy: { createdAt: "desc" },
  });

  return c.json({
    users: users.map(toAdminUser),
  });
});

adminRoutes.get("/users/:id", async (c) => {
  const userId = c.req.param("id");

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: adminUserSelect,
  });

  if (!user) {
    throw new HTTPException(404, { message: "User not found" });
  }

  return c.json({ user: toAdminUser(user) });
});

adminRoutes.patch("/users/:id", async (c) => {
  const userId = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as UpdateUserBody;
  const currentUser = c.get("user");

  if (body.role !== "USER" && body.role !== "ADMIN") {
    throw new HTTPException(400, { message: "Invalid role" });
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true },
  });

  if (!target) {
    throw new HTTPException(404, { message: "User not found" });
  }

  if (userId === currentUser.sub && body.role === "USER") {
    throw new HTTPException(400, {
      message: "You cannot remove your own admin access",
    });
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      role: body.role,
      // Removing admin rights also removes the admin's second factor.
      ...(body.role === "USER" ? { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] } : {}),
    },
    select: publicUserSelect,
  });

  if (target.role !== body.role) {
    // They sign in again with exactly the new rights.
    await revokeUserSessions(userId);
    recordSecurityEvent(c, {
      type: body.role === "ADMIN" ? "ADMIN_GRANTED" : "ADMIN_REMOVED",
      severity: "HIGH",
      message: `${currentUser.email} ${body.role === "ADMIN" ? "gave administrator rights to" : "removed administrator rights from"} ${target.email}.`,
      userId,
      email: target.email,
    });
  }

  return c.json({ user: toPublicUser(updated) });
});

// For an administrator who lost their authenticator. Not usable on yourself.
adminRoutes.post("/users/:id/mfa/reset", async (c) => {
  const userId = c.req.param("id");
  const currentUser = c.get("user");
  if (userId === currentUser.sub) {
    throw new HTTPException(400, { message: "Another administrator must reset your two-factor sign-in" });
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!target) throw new HTTPException(404, { message: "User not found" });

  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] },
  });
  await revokeUserSessions(userId);
  recordSecurityEvent(c, {
    type: "MFA_RESET",
    severity: "HIGH",
    message: `${currentUser.email} reset two-factor sign-in for ${target.email}.`,
    userId,
    email: target.email,
  });
  return c.json({ success: true });
});

adminRoutes.delete("/users/:id", async (c) => {
  const userId = c.req.param("id");
  const currentUser = c.get("user");

  if (userId === currentUser.sub) {
    throw new HTTPException(400, { message: "You cannot delete your own account" });
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true },
  });

  if (!target) {
    throw new HTTPException(404, { message: "User not found" });
  }

  if (target.role === "ADMIN") {
    const adminCount = await prisma.user.count({
      where: { role: "ADMIN" },
    });
    if (adminCount <= 1) {
      throw new HTTPException(400, {
        message: "Cannot delete the last admin account",
      });
    }
  }

  // Clean up dependent records explicitly to prevent foreign key constraint violations
  await prisma.$transaction([
    prisma.otpCode.deleteMany({ where: { email: target.email } }),
    prisma.refreshToken.deleteMany({ where: { userId } }),
    prisma.cryoSearchState.deleteMany({ where: { userId } }),
    prisma.moduleProgress.deleteMany({ where: { userId } }),
    prisma.certificate.deleteMany({ where: { userId } }),
    prisma.enrollment.deleteMany({ where: { userId } }),
    prisma.consultancyBooking.deleteMany({ where: { userId } }),
    prisma.studyMaterialDownload.deleteMany({ where: { userId } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

  return c.json({ success: true });
});

adminRoutes.get("/users/:id/history", async (c) => {
  const userId = c.req.param("id");

  const [
    moduleProgress,
    certificates,
    enrollments,
    kitOrderEvents,
    consultancyBookings,
    studyMaterialDownloads,
  ] = await Promise.all([
    prisma.moduleProgress.findMany({ where: { userId }, orderBy: { startedAt: "desc" } }),
    prisma.certificate.findMany({ where: { userId }, orderBy: { issuedAt: "desc" } }),
    prisma.enrollment.findMany({ where: { userId }, orderBy: { purchasedAt: "desc" } }),
    prisma.kitOrderEvent.findMany({ where: { actorId: userId }, orderBy: { createdAt: "desc" } }),
    prisma.consultancyBooking.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.studyMaterialDownload.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { file: { include: { material: true } } },
    }),
  ]);

  const formatHistoryItem = (item: any, type: string) => {
    switch (type) {
      case "module_progress": {
        const module = item.module;
        return {
          id: item.id,
          title: `Module: ${module?.title || "Unknown"}`,
          description: item.completed ? "Completed" : `In progress (${(item.watchProgress || 0)}%)`,
          timestamp: item.startedAt,
          type: "info",
        };
      }
      case "certificate": {
        const course = item.course;
        return {
          id: item.id,
          title: `Certificate: ${course?.title || "Unknown"}`,
          description: "Course completed",
          timestamp: item.issuedAt,
          type: "success",
        };
      }
      case "enrollment": {
        const course = item.course;
        return {
          id: item.id,
          title: `Course Enrollment: ${course?.title || "Unknown"}`,
          description: item.status,
          timestamp: item.purchasedAt,
          type: "info",
        };
      }
      case "kit_order_event": {
        return {
          id: item.id,
          title: `Kit Order: ${item.note || "Order"}`,
          description: item.status,
          timestamp: item.createdAt,
          type: "info",
        };
      }
      case "consultancy_booking": {
        return {
          id: item.id,
          title: `Consultancy Booking`,
          description: item.consultationType,
          timestamp: item.createdAt,
          type: "info",
        };
      }
      case "study_material_download": {
        const file = item.file;
        return {
          id: item.id,
          title: `Resource downloaded: ${file?.material?.title || "Unknown"}`,
          description: file?.fileName || "Study material",
          timestamp: item.createdAt,
          type: "info",
        };
      }
      default:
        return {
          id: item.id,
          title: "Activity",
          description: "",
          timestamp: item.createdAt,
          type: "info",
        };
    }
  };

  const historyItems = [
    ...moduleProgress.map((item: any) => formatHistoryItem(item, "module_progress")),
    ...certificates.map((item: any) => formatHistoryItem(item, "certificate")),
    ...enrollments.map((item: any) => formatHistoryItem(item, "enrollment")),
    ...kitOrderEvents.map((item: any) => formatHistoryItem(item, "kit_order_event")),
    ...consultancyBookings.map((item: any) => formatHistoryItem(item, "consultancy_booking")),
    ...studyMaterialDownloads.map((item: any) =>
      formatHistoryItem(item, "study_material_download")
    ),
  ];

  historyItems.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return c.json({ history: historyItems });
});

// ─────────────────────────────────────────────
// Admin LMS & CryoSearch Module Pricing & Access Routes
// ─────────────────────────────────────────────

adminRoutes.get("/lms/settings", async (c) => {
  let settings = await prisma.lmsSetting.findUnique({ where: { id: "default" } });
  if (!settings) {
    settings = await prisma.lmsSetting.create({
      data: {
        id: "default",
        repoPrice: 149900,
        stockPrice: 149900,
        budgetPrice: 149900,
        logbookPrice: 199900,
        twoSectionDiscountPct: 15,
        threeSectionDiscountPct: 25,
        fullAccessPrice: 399900,
        currency: "INR",
      },
    });
  }
  return c.json({ settings });
});

adminRoutes.put("/lms/settings", async (c) => {
  const body = await c.req.json<{
    repoPrice?: number;
    stockPrice?: number;
    budgetPrice?: number;
    logbookPrice?: number;
    twoSectionDiscountPct?: number;
    threeSectionDiscountPct?: number;
    fullAccessPrice?: number;
    currency?: string;
  }>();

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
    },
    update: {
      ...(body.repoPrice !== undefined && { repoPrice: Math.max(0, Math.round(body.repoPrice)) }),
      ...(body.stockPrice !== undefined && { stockPrice: Math.max(0, Math.round(body.stockPrice)) }),
      ...(body.budgetPrice !== undefined && { budgetPrice: Math.max(0, Math.round(body.budgetPrice)) }),
      ...(body.logbookPrice !== undefined && { logbookPrice: Math.max(0, Math.round(body.logbookPrice)) }),
      ...(body.twoSectionDiscountPct !== undefined && { twoSectionDiscountPct: Math.max(0, Math.min(100, Math.round(body.twoSectionDiscountPct))) }),
      ...(body.threeSectionDiscountPct !== undefined && { threeSectionDiscountPct: Math.max(0, Math.min(100, Math.round(body.threeSectionDiscountPct))) }),
      ...(body.fullAccessPrice !== undefined && { fullAccessPrice: Math.max(0, Math.round(body.fullAccessPrice)) }),
      ...(body.currency && { currency: body.currency.trim().toUpperCase() }),
    },
  });

  return c.json({ settings: updated, message: "LMS pricing settings updated successfully" });
});

adminRoutes.get("/lms/users", async (c) => {
  const search = c.req.query("search")?.trim().toLowerCase();
  const where = search
    ? {
        OR: [
          { name: { contains: search, mode: "insensitive" as const } },
          { email: { contains: search, mode: "insensitive" as const } },
        ],
      }
    : {};

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      lmsAccesses: {
        select: {
          id: true,
          section: true,
          grantedBy: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return c.json({ users });
});

adminRoutes.post("/lms/grant-access", async (c) => {
  const body = await c.req.json<{
    userId: string;
    section: string;
    action: "GRANT" | "REVOKE";
  }>();

  if (!body.userId || !body.section) {
    throw new HTTPException(400, { message: "Missing userId or section" });
  }

  if (body.action === "GRANT") {
    await prisma.lmsAccess.upsert({
      where: { userId_section: { userId: body.userId, section: body.section } },
      create: { userId: body.userId, section: body.section, grantedBy: "ADMIN" },
      update: { grantedBy: "ADMIN" },
    });
    return c.json({ success: true, message: `Granted ${body.section} access.` });
  } else {
    await prisma.lmsAccess.deleteMany({
      where: { userId: body.userId, section: body.section },
    });
    return c.json({ success: true, message: `Revoked ${body.section} access.` });
  }
});

adminRoutes.get("/lms/payments", async (c) => {
  const payments = await prisma.payment.findMany({
    where: { lmsSections: { isEmpty: false } },
    include: {
      user: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return c.json({ payments });
});

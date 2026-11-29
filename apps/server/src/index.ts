import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { prisma } from "./lib/prisma.js";
import { authRoutes } from "./routes/auth.js";
import { adminRoutes } from "./routes/admin.js";
import { materialsRoutes } from "./routes/materials.js";
import { adminMaterialsRoutes } from "./routes/admin-materials.js";
import { adminKitsRoutes } from "./routes/admin-kits.js";
import { adminKitModulesRoutes } from "./routes/admin-kit-modules.js";
import { kitsRoutes } from "./routes/kits.js";
import { adminCoursesRoutes } from "./routes/admin-courses.js";
import { adminConsultancyRoutes } from "./routes/admin-consultancy.js";
import { coursesRoutes, certificateRoutes } from "./routes/courses.js";
import { consultancyRoutes } from "./routes/consultancy.js";
import { paymentsRoutes } from "./routes/payments.js";
import { cryoSearchRoutes, cryoSearchPublicRoutes } from "./routes/cryosearch.js";
import { toolsRoutes } from "./routes/tools.js";
import { adminOrdersRoutes } from "./routes/admin-orders.js";
import { adminMaintenanceRoutes, maintenanceRoutes } from "./routes/maintenance.js";
import { maintenanceMiddleware } from "./middleware/maintenance.js";
import { budgetRoutes } from "./routes/budget.js";
import { logbookRoutes } from "./routes/logbook.js";
import { stockRoutes } from "./routes/stock.js";
import { lmsRoutes } from "./routes/lms.js";
import { adminLmsRoutes } from "./routes/admin-lms.js";
import { mediaRoutes } from "./routes/media.js";
import { activityRoutes, adminActivityRoutes } from "./routes/activity.js";
import { posterRoutes, adminPosterRoutes } from "./routes/posters.js";
import { activityMiddleware } from "./lib/activity.js";
import { requestContextMiddleware } from "./lib/request-context.js";
import { csrfMiddleware } from "./middleware/csrf.js";
import { requestSizeLimit } from "./middleware/body-limit.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { adminSecurityRoutes, limitRoutes } from "./routes/security.js";
import { assertSafeConfiguration } from "./lib/config-check.js";
import { CodedError } from "./lib/errors.js";

const app = new Hono();
const port = Number(process.env.PORT) || 3000;
const frontendOrigin = process.env.FRONTEND_ORIGIN || "http://localhost:3001";

app.use(
  "*",
  cors({
    origin: frontendOrigin,
    credentials: true,
    allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })
);

app.use(
  "*",
  secureHeaders({
    // Images and files are loaded by the web app from this API's origin.
    crossOriginResourcePolicy: "cross-origin",
    xFrameOptions: "SAMEORIGIN",
  })
);

assertSafeConfiguration();

app.use("*", requestContextMiddleware);

app.get("/health", (c) => c.json({ status: "ok" }));

app.get("/", (c) => c.json({ status: "ok" }));

app.get("/health/db", async (c) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return c.json({ status: "ok", database: "connected" });
  } catch {
    return c.json({ status: "error", database: "disconnected" }, 503);
  }
});

app.use("*", requestSizeLimit);
app.use("*", csrfMiddleware);
app.use("*", activityMiddleware);
app.use("*", maintenanceMiddleware);

app.route("/auth", authRoutes);
app.route("/admin/materials", adminMaterialsRoutes);
app.route("/admin/kits", adminKitsRoutes);
app.route("/admin/kit-modules", adminKitModulesRoutes);
app.route("/admin/lms", adminLmsRoutes);
app.route("/admin/activity", adminActivityRoutes);
app.route("/admin/security", adminSecurityRoutes);
app.route("/limits", limitRoutes);
app.route("/webhooks", webhookRoutes);
app.route("/admin/posters", adminPosterRoutes);
app.route("/activity", activityRoutes);
app.route("/posters", posterRoutes);
app.route("/admin", adminCoursesRoutes);
app.route("/admin", adminConsultancyRoutes);
app.route("/admin", adminOrdersRoutes);
app.route("/admin", adminRoutes);
app.route("/admin/maintenance", adminMaintenanceRoutes);
app.route("/maintenance", maintenanceRoutes);
app.route("/materials", materialsRoutes);
app.route("/kits", kitsRoutes);
app.route("/courses", coursesRoutes);
app.route("/consultancy", consultancyRoutes);
app.route("/payments", paymentsRoutes);
app.route("/certificates", certificateRoutes);
app.route("/cryosearch", cryoSearchPublicRoutes);
app.route("/cryosearch", cryoSearchRoutes);
app.route("/tools", toolsRoutes);
app.route("/budgets", budgetRoutes);
app.route("/logbook", logbookRoutes);
app.route("/stock", stockRoutes);
app.route("/lms", lmsRoutes);
app.route("/media", mediaRoutes);




app.onError((err, c) => {
  if (err instanceof CodedError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }

  console.error(err);
  return c.json({ error: "Internal server error" }, 500);
});

console.log(`Server running on http://localhost:${port}`);

serve({ fetch: app.fetch, port, hostname: "0.0.0.0" });

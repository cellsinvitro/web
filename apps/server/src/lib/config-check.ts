/**
 * Report unsafe settings at startup. Only values that would make sign-in
 * forgeable stop a production server from starting.
 */
export function assertSafeConfiguration() {
  const production = process.env.NODE_ENV === "production";

  for (const name of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
    const value = process.env[name] || "";
    const unsafe = value.length < 32 || /replace-with/i.test(value);
    if (unsafe && production) {
      throw new Error(`${name} must be a random value of at least 32 characters`);
    }
    if (unsafe) console.warn(`[config] ${name} is weak or missing.`);
  }
  if (
    process.env.JWT_ACCESS_SECRET &&
    process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET &&
    production
  ) {
    throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different");
  }

  const recommended: Record<string, string> = {
    CERTIFICATE_SECRET: "certificates fall back to a value derived from JWT_REFRESH_SECRET",
    MFA_ENCRYPTION_KEY: "rotating JWT_REFRESH_SECRET will break existing two-factor setups",
    RAZORPAY_WEBHOOK_SECRET: "payments confirmed or refunded outside the browser are not picked up",
    PROXY_SHARED_SECRET: "per-address rate limits rely on a header callers can forge",
  };
  for (const [name, consequence] of Object.entries(recommended)) {
    if (!process.env[name]?.trim()) console.warn(`[config] ${name} is not set: ${consequence}.`);
  }
}

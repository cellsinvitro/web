/**
 * Emergency use: an administrator who lost both the authenticator and the
 * recovery codes. Run on the server with access to the database:
 *
 *   npm run admin:reset-mfa --workspace=server -- someone@example.org
 */
import "dotenv/config";
import { disconnectPrisma, prisma } from "../lib/prisma.js";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run admin:reset-mfa --workspace=server -- <email>");
  process.exit(1);
}

const user = await prisma.user.findUnique({ where: { email } });
if (!user) {
  console.error("No account with that email.");
  process.exitCode = 1;
} else {
  await prisma.user.update({
    where: { id: user.id },
    data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] },
  });
  await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.securityEvent.create({
    data: {
      type: "MFA_RESET",
      severity: "HIGH",
      message: "Two-factor sign-in was reset from the command line.",
      userId: user.id,
      email: user.email,
    },
  });
  console.log("Two-factor sign-in reset. They must sign in and set it up again.");
}
await disconnectPrisma();

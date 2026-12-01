-- Remove admin two-factor (MFA/TOTP) columns from User and Session.
ALTER TABLE "User"
  DROP COLUMN IF EXISTS "totpSecret",
  DROP COLUMN IF EXISTS "totpEnabledAt",
  DROP COLUMN IF EXISTS "totpLastStep",
  DROP COLUMN IF EXISTS "recoveryCodes";

ALTER TABLE "Session"
  DROP COLUMN IF EXISTS "mfaVerifiedAt";

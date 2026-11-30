-- Creates everything in schema.prisma that earlier migrations missed. Safe to
-- run on a database that already has some or all of these objects.

-- Enums

DO $$ BEGIN
  CREATE TYPE "OtpPurpose" AS ENUM ('REGISTRATION', 'PASSWORD_RESET', 'LOGIN');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ResourceAccessScope" AS ENUM ('FULL_LIBRARY', 'MODULE', 'FILE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "InstrumentStatus" AS ENUM ('ACTIVE', 'UNDER_MAINTENANCE', 'OUT_OF_SERVICE', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "BookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PlanType" AS ENUM ('SINGLE_USER', 'TEAM_ADMIN_5');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ModuleKey" AS ENUM ('STOCK', 'CRYO', 'LOGBOOK', 'BUDGET');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabMemberRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "NotebookTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "StockTransactionType" AS ENUM ('ADD', 'ISSUE', 'RESTOCK', 'STOCKOUT', 'ADJUSTMENT', 'EDIT', 'LOCATION_CHANGE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "StorageTemperature" AS ENUM ('AMBIENT', 'FRIDGE_2_8', 'FREEZER_MINUS_20', 'DEEP_FREEZER_MINUS_80');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "HazardStatus" AS ENUM ('HAZARDOUS', 'NON_HAZARDOUS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabAttendanceStatus" AS ENUM ('PRESENT_ON_SITE', 'WORKING_FROM_HOME', 'ON_LEAVE', 'ABSENT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Tables

CREATE TABLE IF NOT EXISTS "CryoInvite" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "inviteeEmail" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "allowedModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CryoInvite_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ResourceLibrarySetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "price" INTEGER NOT NULL DEFAULT 0,
    "originalPrice" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourceLibrarySetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LmsSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "repoPrice" INTEGER NOT NULL DEFAULT 149900,
    "stockPrice" INTEGER NOT NULL DEFAULT 149900,
    "budgetPrice" INTEGER NOT NULL DEFAULT 149900,
    "logbookPrice" INTEGER NOT NULL DEFAULT 199900,
    "twoSectionDiscountPct" INTEGER NOT NULL DEFAULT 15,
    "threeSectionDiscountPct" INTEGER NOT NULL DEFAULT 25,
    "fullAccessPrice" INTEGER NOT NULL DEFAULT 399900,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "bannerImageUrl" TEXT,
    "bannerTitle" TEXT NOT NULL DEFAULT 'Lab Management Suite (LMS)',
    "bannerSubtitle" TEXT NOT NULL DEFAULT 'Integrated software solutions to manage cryostorage, lab inventory, electronic logbooks, and research budgets.',
    "bannerBadge" TEXT NOT NULL DEFAULT 'Lab Management Suite',
    "bannerCtaLabel" TEXT NOT NULL DEFAULT 'Contact us',
    "bannerCtaHref" TEXT NOT NULL DEFAULT '/contact',
    "bannerSecondaryLabel" TEXT NOT NULL DEFAULT 'Speak to an expert',
    "bannerSecondaryHref" TEXT NOT NULL DEFAULT '/contact',
    "masterTabs" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsSetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LmsAccess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "grantedBy" TEXT NOT NULL DEFAULT 'PAYMENT',
    "paymentId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ResourceAccess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" "ResourceAccessScope" NOT NULL,
    "materialId" TEXT,
    "fileId" TEXT,
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "OtpCode" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "payload" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabWorkspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT NOT NULL,
    "planType" "PlanType" NOT NULL DEFAULT 'TEAM_ADMIN_5',
    "maxSeats" INTEGER NOT NULL DEFAULT 5,
    "enabledModules" "ModuleKey"[] DEFAULT ARRAY['STOCK', 'CRYO', 'LOGBOOK', 'BUDGET']::"ModuleKey"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabWorkspace_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabMember" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "LabMemberRole" NOT NULL DEFAULT 'MEMBER',
    "canViewLogbook" BOOLEAN NOT NULL DEFAULT true,
    "canCreateEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOwnEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOthersEntries" BOOLEAN NOT NULL DEFAULT false,
    "canManageInstruments" BOOLEAN NOT NULL DEFAULT false,
    "canGenerateReports" BOOLEAN NOT NULL DEFAULT false,
    "canViewStock" BOOLEAN NOT NULL DEFAULT true,
    "canAddStock" BOOLEAN NOT NULL DEFAULT true,
    "canEditStock" BOOLEAN NOT NULL DEFAULT false,
    "canIssueStock" BOOLEAN NOT NULL DEFAULT true,
    "canRestockStock" BOOLEAN NOT NULL DEFAULT false,
    "canManageStockSettings" BOOLEAN NOT NULL DEFAULT false,
    "canViewCryo" BOOLEAN NOT NULL DEFAULT true,
    "canAddCryo" BOOLEAN NOT NULL DEFAULT true,
    "canEditCryo" BOOLEAN NOT NULL DEFAULT false,
    "canManageCryoSettings" BOOLEAN NOT NULL DEFAULT false,
    "canViewBudget" BOOLEAN NOT NULL DEFAULT true,
    "canCreateBudget" BOOLEAN NOT NULL DEFAULT true,
    "canEditBudget" BOOLEAN NOT NULL DEFAULT false,
    "canManageBudgetSettings" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabInvite" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "inviteeEmail" TEXT NOT NULL,
    "role" "LabMemberRole" NOT NULL DEFAULT 'MEMBER',
    "canViewLogbook" BOOLEAN NOT NULL DEFAULT true,
    "canCreateEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOwnEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOthersEntries" BOOLEAN NOT NULL DEFAULT false,
    "canManageInstruments" BOOLEAN NOT NULL DEFAULT false,
    "canGenerateReports" BOOLEAN NOT NULL DEFAULT false,
    "canViewStock" BOOLEAN NOT NULL DEFAULT true,
    "canAddStock" BOOLEAN NOT NULL DEFAULT true,
    "canEditStock" BOOLEAN NOT NULL DEFAULT false,
    "canIssueStock" BOOLEAN NOT NULL DEFAULT true,
    "canRestockStock" BOOLEAN NOT NULL DEFAULT false,
    "canManageStockSettings" BOOLEAN NOT NULL DEFAULT false,
    "canViewCryo" BOOLEAN NOT NULL DEFAULT true,
    "canAddCryo" BOOLEAN NOT NULL DEFAULT true,
    "canEditCryo" BOOLEAN NOT NULL DEFAULT false,
    "canManageCryoSettings" BOOLEAN NOT NULL DEFAULT false,
    "canViewBudget" BOOLEAN NOT NULL DEFAULT true,
    "canCreateBudget" BOOLEAN NOT NULL DEFAULT true,
    "canEditBudget" BOOLEAN NOT NULL DEFAULT false,
    "canManageBudgetSettings" BOOLEAN NOT NULL DEFAULT false,
    "token" TEXT NOT NULL,
    "status" "LabInviteStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabInvite_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Instrument" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "installedOn" TIMESTAMP(3),
    "lastServiceDate" TIMESTAMP(3),
    "lastCleaningDate" TIMESTAMP(3),
    "nextServiceDate" TIMESTAMP(3),
    "inchargeName" TEXT,
    "inchargeContact" TEXT,
    "description" TEXT,
    "status" "InstrumentStatus" NOT NULL DEFAULT 'ACTIVE',
    "labId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Instrument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InstrumentBooking" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "startDateTime" TIMESTAMP(3) NOT NULL,
    "endDateTime" TIMESTAMP(3) NOT NULL,
    "remarks" TEXT,
    "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "InstrumentBooking_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LogbookPermission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "canViewLogbook" BOOLEAN NOT NULL DEFAULT true,
    "canCreateEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOwnEntries" BOOLEAN NOT NULL DEFAULT true,
    "canEditOthersEntries" BOOLEAN NOT NULL DEFAULT false,
    "canManageInstruments" BOOLEAN NOT NULL DEFAULT false,
    "canGenerateReports" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LogbookPermission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LogbookActivity" (
    "id" TEXT NOT NULL,
    "labId" TEXT,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "instrumentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogbookActivity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabNotebookEntry" (
    "id" TEXT NOT NULL,
    "labId" TEXT,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "content" TEXT NOT NULL,
    "richContent" JSONB,
    "entryTime" TEXT,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabNotebookEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "NotebookTask" (
    "id" TEXT NOT NULL,
    "labId" TEXT,
    "assignedToId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" "NotebookTaskStatus" NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMP(3),
    "completedNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotebookTask_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "NotebookActivityLog" (
    "id" TEXT NOT NULL,
    "labId" TEXT,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "entryId" TEXT,
    "targetUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotebookActivityLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockSettings" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
    "nearExpiryDays" INTEGER NOT NULL DEFAULT 90,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockCategory" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockTag" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockTag_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Location" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockItem" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "casNo" TEXT,
    "make" TEXT,
    "catalogueNo" TEXT,
    "packSize" TEXT,
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "currentQty" INTEGER NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3),
    "categoryId" TEXT,
    "hazardStatus" "HazardStatus" NOT NULL DEFAULT 'NON_HAZARDOUS',
    "storageTemperature" "StorageTemperature" NOT NULL DEFAULT 'AMBIENT',
    "locationId" TEXT,
    "remarks" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockItemTag" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "StockItemTag_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockTransaction" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "type" "StockTransactionType" NOT NULL,
    "createdById" TEXT NOT NULL,
    "purpose" TEXT,
    "projectName" TEXT,
    "reason" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockTransactionItem" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "previousQty" INTEGER NOT NULL,
    "newQty" INTEGER NOT NULL,

    CONSTRAINT "StockTransactionItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StockActivityLog" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "action" "StockTransactionType" NOT NULL,
    "itemId" TEXT,
    "itemName" TEXT NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "previousQty" INTEGER NOT NULL,
    "newQty" INTEGER NOT NULL,
    "reason" TEXT,
    "purpose" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockActivityLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabAttendance" (
    "id" TEXT NOT NULL,
    "labId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "status" "LabAttendanceStatus" NOT NULL DEFAULT 'PRESENT_ON_SITE',
    "checkInTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkOutTime" TIMESTAMP(3),
    "note" TEXT,
    "markedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabAttendance_pkey" PRIMARY KEY ("id")
);

-- Columns and defaults

ALTER TABLE "ResourceLibrarySetting" ADD COLUMN IF NOT EXISTS "originalPrice" INTEGER;

ALTER TABLE "CourseModule" ADD COLUMN IF NOT EXISTS "questionsPerAttempt" INTEGER;

ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "lmsSections" TEXT[],
ADD COLUMN IF NOT EXISTS "resourceScope" "ResourceAccessScope",
ADD COLUMN IF NOT EXISTS "studyMaterialFileId" TEXT,
ADD COLUMN IF NOT EXISTS "studyMaterialId" TEXT;

ALTER TABLE "StudyMaterial" ADD COLUMN IF NOT EXISTS "price" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "StudyMaterialFile" ADD COLUMN IF NOT EXISTS "price" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ToolDefinition" ALTER COLUMN "updatedAt" DROP DEFAULT;

ALTER TABLE "ToolGeneralSetting" ALTER COLUMN "updatedAt" DROP DEFAULT;

ALTER TABLE "ToolSubscriptionPlan" ALTER COLUMN "updatedAt" DROP DEFAULT;

ALTER TABLE "UserToolQuotaOverride" ALTER COLUMN "updatedAt" DROP DEFAULT;

ALTER TABLE "UserToolSubscription" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- Indexes

CREATE UNIQUE INDEX IF NOT EXISTS "CryoInvite_token_key" ON "CryoInvite"("token");

CREATE INDEX IF NOT EXISTS "CryoInvite_token_idx" ON "CryoInvite"("token");

CREATE INDEX IF NOT EXISTS "CryoInvite_ownerId_idx" ON "CryoInvite"("ownerId");

CREATE INDEX IF NOT EXISTS "LmsAccess_userId_idx" ON "LmsAccess"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "LmsAccess_userId_section_key" ON "LmsAccess"("userId", "section");

CREATE INDEX IF NOT EXISTS "ResourceAccess_userId_idx" ON "ResourceAccess"("userId");

CREATE INDEX IF NOT EXISTS "ResourceAccess_materialId_idx" ON "ResourceAccess"("materialId");

CREATE INDEX IF NOT EXISTS "ResourceAccess_fileId_idx" ON "ResourceAccess"("fileId");

CREATE UNIQUE INDEX IF NOT EXISTS "ResourceAccess_userId_scope_materialId_fileId_key" ON "ResourceAccess"("userId", "scope", "materialId", "fileId");

CREATE INDEX IF NOT EXISTS "OtpCode_email_purpose_idx" ON "OtpCode"("email", "purpose");

CREATE INDEX IF NOT EXISTS "LabWorkspace_ownerId_idx" ON "LabWorkspace"("ownerId");

CREATE INDEX IF NOT EXISTS "LabMember_labId_idx" ON "LabMember"("labId");

CREATE INDEX IF NOT EXISTS "LabMember_userId_idx" ON "LabMember"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "LabMember_labId_userId_key" ON "LabMember"("labId", "userId");

CREATE UNIQUE INDEX IF NOT EXISTS "LabInvite_token_key" ON "LabInvite"("token");

CREATE INDEX IF NOT EXISTS "LabInvite_labId_idx" ON "LabInvite"("labId");

CREATE INDEX IF NOT EXISTS "LabInvite_inviteeEmail_idx" ON "LabInvite"("inviteeEmail");

CREATE INDEX IF NOT EXISTS "Instrument_labId_idx" ON "Instrument"("labId");

CREATE INDEX IF NOT EXISTS "Instrument_code_idx" ON "Instrument"("code");

CREATE INDEX IF NOT EXISTS "InstrumentBooking_instrumentId_date_idx" ON "InstrumentBooking"("instrumentId", "date");

CREATE INDEX IF NOT EXISTS "InstrumentBooking_instrumentId_startDateTime_endDateTime_idx" ON "InstrumentBooking"("instrumentId", "startDateTime", "endDateTime");

CREATE INDEX IF NOT EXISTS "InstrumentBooking_userId_idx" ON "InstrumentBooking"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "LogbookPermission_userId_key" ON "LogbookPermission"("userId");

CREATE INDEX IF NOT EXISTS "LogbookActivity_labId_idx" ON "LogbookActivity"("labId");

CREATE INDEX IF NOT EXISTS "LogbookActivity_userId_idx" ON "LogbookActivity"("userId");

CREATE INDEX IF NOT EXISTS "LogbookActivity_instrumentId_createdAt_idx" ON "LogbookActivity"("instrumentId", "createdAt");

CREATE INDEX IF NOT EXISTS "LabNotebookEntry_labId_idx" ON "LabNotebookEntry"("labId");

CREATE INDEX IF NOT EXISTS "LabNotebookEntry_userId_idx" ON "LabNotebookEntry"("userId");

CREATE INDEX IF NOT EXISTS "LabNotebookEntry_date_idx" ON "LabNotebookEntry"("date");

CREATE INDEX IF NOT EXISTS "NotebookTask_labId_idx" ON "NotebookTask"("labId");

CREATE INDEX IF NOT EXISTS "NotebookTask_assignedToId_idx" ON "NotebookTask"("assignedToId");

CREATE INDEX IF NOT EXISTS "NotebookTask_assignedById_idx" ON "NotebookTask"("assignedById");

CREATE INDEX IF NOT EXISTS "NotebookTask_status_idx" ON "NotebookTask"("status");

CREATE INDEX IF NOT EXISTS "NotebookActivityLog_labId_createdAt_idx" ON "NotebookActivityLog"("labId", "createdAt");

CREATE INDEX IF NOT EXISTS "NotebookActivityLog_userId_idx" ON "NotebookActivityLog"("userId");

CREATE INDEX IF NOT EXISTS "NotebookActivityLog_targetUserId_idx" ON "NotebookActivityLog"("targetUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "StockSettings_labId_key" ON "StockSettings"("labId");

CREATE INDEX IF NOT EXISTS "StockCategory_labId_sortOrder_idx" ON "StockCategory"("labId", "sortOrder");

CREATE UNIQUE INDEX IF NOT EXISTS "StockCategory_labId_name_key" ON "StockCategory"("labId", "name");

CREATE INDEX IF NOT EXISTS "StockTag_labId_sortOrder_idx" ON "StockTag"("labId", "sortOrder");

CREATE UNIQUE INDEX IF NOT EXISTS "StockTag_labId_name_key" ON "StockTag"("labId", "name");

CREATE INDEX IF NOT EXISTS "Location_labId_idx" ON "Location"("labId");

CREATE INDEX IF NOT EXISTS "Location_parentId_idx" ON "Location"("parentId");

CREATE INDEX IF NOT EXISTS "StockItem_labId_isArchived_idx" ON "StockItem"("labId", "isArchived");

CREATE INDEX IF NOT EXISTS "StockItem_labId_categoryId_idx" ON "StockItem"("labId", "categoryId");

CREATE INDEX IF NOT EXISTS "StockItem_labId_locationId_idx" ON "StockItem"("labId", "locationId");

CREATE INDEX IF NOT EXISTS "StockItem_expiryDate_idx" ON "StockItem"("expiryDate");

CREATE INDEX IF NOT EXISTS "StockItemTag_itemId_idx" ON "StockItemTag"("itemId");

CREATE INDEX IF NOT EXISTS "StockItemTag_tagId_idx" ON "StockItemTag"("tagId");

CREATE UNIQUE INDEX IF NOT EXISTS "StockItemTag_itemId_tagId_key" ON "StockItemTag"("itemId", "tagId");

CREATE INDEX IF NOT EXISTS "StockTransaction_labId_createdAt_idx" ON "StockTransaction"("labId", "createdAt");

CREATE INDEX IF NOT EXISTS "StockTransaction_labId_type_idx" ON "StockTransaction"("labId", "type");

CREATE INDEX IF NOT EXISTS "StockTransaction_createdById_idx" ON "StockTransaction"("createdById");

CREATE INDEX IF NOT EXISTS "StockTransactionItem_transactionId_idx" ON "StockTransactionItem"("transactionId");

CREATE INDEX IF NOT EXISTS "StockTransactionItem_itemId_idx" ON "StockTransactionItem"("itemId");

CREATE INDEX IF NOT EXISTS "StockActivityLog_labId_createdAt_idx" ON "StockActivityLog"("labId", "createdAt");

CREATE INDEX IF NOT EXISTS "StockActivityLog_labId_userId_idx" ON "StockActivityLog"("labId", "userId");

CREATE INDEX IF NOT EXISTS "StockActivityLog_labId_itemId_idx" ON "StockActivityLog"("labId", "itemId");

CREATE INDEX IF NOT EXISTS "StockActivityLog_labId_action_idx" ON "StockActivityLog"("labId", "action");

CREATE INDEX IF NOT EXISTS "LabAttendance_labId_date_idx" ON "LabAttendance"("labId", "date");

CREATE INDEX IF NOT EXISTS "LabAttendance_userId_idx" ON "LabAttendance"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "LabAttendance_labId_userId_date_key" ON "LabAttendance"("labId", "userId", "date");

CREATE INDEX IF NOT EXISTS "Payment_studyMaterialId_idx" ON "Payment"("studyMaterialId");

CREATE INDEX IF NOT EXISTS "Payment_studyMaterialFileId_idx" ON "Payment"("studyMaterialFileId");

-- Foreign keys

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CryoInvite_ownerId_fkey' AND conrelid = '"CryoInvite"'::regclass) THEN
    ALTER TABLE "CryoInvite" ADD CONSTRAINT "CryoInvite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LmsAccess_userId_fkey' AND conrelid = '"LmsAccess"'::regclass) THEN
    ALTER TABLE "LmsAccess" ADD CONSTRAINT "LmsAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LmsAccess_paymentId_fkey' AND conrelid = '"LmsAccess"'::regclass) THEN
    ALTER TABLE "LmsAccess" ADD CONSTRAINT "LmsAccess_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceAccess_userId_fkey' AND conrelid = '"ResourceAccess"'::regclass) THEN
    ALTER TABLE "ResourceAccess" ADD CONSTRAINT "ResourceAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceAccess_materialId_fkey' AND conrelid = '"ResourceAccess"'::regclass) THEN
    ALTER TABLE "ResourceAccess" ADD CONSTRAINT "ResourceAccess_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "StudyMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceAccess_fileId_fkey' AND conrelid = '"ResourceAccess"'::regclass) THEN
    ALTER TABLE "ResourceAccess" ADD CONSTRAINT "ResourceAccess_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StudyMaterialFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceAccess_paymentId_fkey' AND conrelid = '"ResourceAccess"'::regclass) THEN
    ALTER TABLE "ResourceAccess" ADD CONSTRAINT "ResourceAccess_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Payment_studyMaterialId_fkey' AND conrelid = '"Payment"'::regclass) THEN
    ALTER TABLE "Payment" ADD CONSTRAINT "Payment_studyMaterialId_fkey" FOREIGN KEY ("studyMaterialId") REFERENCES "StudyMaterial"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Payment_studyMaterialFileId_fkey' AND conrelid = '"Payment"'::regclass) THEN
    ALTER TABLE "Payment" ADD CONSTRAINT "Payment_studyMaterialFileId_fkey" FOREIGN KEY ("studyMaterialFileId") REFERENCES "StudyMaterialFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Consultant_categoryId_fkey' AND conrelid = '"Consultant"'::regclass AND confdeltype = 'n') THEN
    ALTER TABLE "Consultant" DROP CONSTRAINT IF EXISTS "Consultant_categoryId_fkey";
    ALTER TABLE "Consultant" ADD CONSTRAINT "Consultant_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ConsultancyCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConsultancyBooking_categoryId_fkey' AND conrelid = '"ConsultancyBooking"'::regclass AND confdeltype = 'n') THEN
    ALTER TABLE "ConsultancyBooking" DROP CONSTRAINT IF EXISTS "ConsultancyBooking_categoryId_fkey";
    ALTER TABLE "ConsultancyBooking" ADD CONSTRAINT "ConsultancyBooking_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ConsultancyCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabWorkspace_ownerId_fkey' AND conrelid = '"LabWorkspace"'::regclass) THEN
    ALTER TABLE "LabWorkspace" ADD CONSTRAINT "LabWorkspace_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabMember_labId_fkey' AND conrelid = '"LabMember"'::regclass) THEN
    ALTER TABLE "LabMember" ADD CONSTRAINT "LabMember_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabMember_userId_fkey' AND conrelid = '"LabMember"'::regclass) THEN
    ALTER TABLE "LabMember" ADD CONSTRAINT "LabMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabInvite_labId_fkey' AND conrelid = '"LabInvite"'::regclass) THEN
    ALTER TABLE "LabInvite" ADD CONSTRAINT "LabInvite_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabInvite_inviterId_fkey' AND conrelid = '"LabInvite"'::regclass) THEN
    ALTER TABLE "LabInvite" ADD CONSTRAINT "LabInvite_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Instrument_labId_fkey' AND conrelid = '"Instrument"'::regclass) THEN
    ALTER TABLE "Instrument" ADD CONSTRAINT "Instrument_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InstrumentBooking_instrumentId_fkey' AND conrelid = '"InstrumentBooking"'::regclass) THEN
    ALTER TABLE "InstrumentBooking" ADD CONSTRAINT "InstrumentBooking_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InstrumentBooking_userId_fkey' AND conrelid = '"InstrumentBooking"'::regclass) THEN
    ALTER TABLE "InstrumentBooking" ADD CONSTRAINT "InstrumentBooking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LogbookPermission_userId_fkey' AND conrelid = '"LogbookPermission"'::regclass) THEN
    ALTER TABLE "LogbookPermission" ADD CONSTRAINT "LogbookPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LogbookActivity_instrumentId_fkey' AND conrelid = '"LogbookActivity"'::regclass) THEN
    ALTER TABLE "LogbookActivity" ADD CONSTRAINT "LogbookActivity_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LogbookActivity_labId_fkey' AND conrelid = '"LogbookActivity"'::regclass) THEN
    ALTER TABLE "LogbookActivity" ADD CONSTRAINT "LogbookActivity_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabNotebookEntry_userId_fkey' AND conrelid = '"LabNotebookEntry"'::regclass) THEN
    ALTER TABLE "LabNotebookEntry" ADD CONSTRAINT "LabNotebookEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabNotebookEntry_labId_fkey' AND conrelid = '"LabNotebookEntry"'::regclass) THEN
    ALTER TABLE "LabNotebookEntry" ADD CONSTRAINT "LabNotebookEntry_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotebookTask_assignedToId_fkey' AND conrelid = '"NotebookTask"'::regclass) THEN
    ALTER TABLE "NotebookTask" ADD CONSTRAINT "NotebookTask_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotebookTask_assignedById_fkey' AND conrelid = '"NotebookTask"'::regclass) THEN
    ALTER TABLE "NotebookTask" ADD CONSTRAINT "NotebookTask_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotebookTask_labId_fkey' AND conrelid = '"NotebookTask"'::regclass) THEN
    ALTER TABLE "NotebookTask" ADD CONSTRAINT "NotebookTask_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotebookActivityLog_labId_fkey' AND conrelid = '"NotebookActivityLog"'::regclass) THEN
    ALTER TABLE "NotebookActivityLog" ADD CONSTRAINT "NotebookActivityLog_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotebookActivityLog_entryId_fkey' AND conrelid = '"NotebookActivityLog"'::regclass) THEN
    ALTER TABLE "NotebookActivityLog" ADD CONSTRAINT "NotebookActivityLog_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LabNotebookEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockSettings_labId_fkey' AND conrelid = '"StockSettings"'::regclass) THEN
    ALTER TABLE "StockSettings" ADD CONSTRAINT "StockSettings_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockCategory_labId_fkey' AND conrelid = '"StockCategory"'::regclass) THEN
    ALTER TABLE "StockCategory" ADD CONSTRAINT "StockCategory_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTag_labId_fkey' AND conrelid = '"StockTag"'::regclass) THEN
    ALTER TABLE "StockTag" ADD CONSTRAINT "StockTag_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Location_labId_fkey' AND conrelid = '"Location"'::regclass) THEN
    ALTER TABLE "Location" ADD CONSTRAINT "Location_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Location_parentId_fkey' AND conrelid = '"Location"'::regclass) THEN
    ALTER TABLE "Location" ADD CONSTRAINT "Location_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_labId_fkey' AND conrelid = '"StockItem"'::regclass) THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_categoryId_fkey' AND conrelid = '"StockItem"'::regclass) THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "StockCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_locationId_fkey' AND conrelid = '"StockItem"'::regclass) THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItem_createdById_fkey' AND conrelid = '"StockItem"'::regclass) THEN
    ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItemTag_itemId_fkey' AND conrelid = '"StockItemTag"'::regclass) THEN
    ALTER TABLE "StockItemTag" ADD CONSTRAINT "StockItemTag_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockItemTag_tagId_fkey' AND conrelid = '"StockItemTag"'::regclass) THEN
    ALTER TABLE "StockItemTag" ADD CONSTRAINT "StockItemTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "StockTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransaction_labId_fkey' AND conrelid = '"StockTransaction"'::regclass) THEN
    ALTER TABLE "StockTransaction" ADD CONSTRAINT "StockTransaction_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransaction_createdById_fkey' AND conrelid = '"StockTransaction"'::regclass) THEN
    ALTER TABLE "StockTransaction" ADD CONSTRAINT "StockTransaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransactionItem_transactionId_fkey' AND conrelid = '"StockTransactionItem"'::regclass) THEN
    ALTER TABLE "StockTransactionItem" ADD CONSTRAINT "StockTransactionItem_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "StockTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransactionItem_itemId_fkey' AND conrelid = '"StockTransactionItem"'::regclass) THEN
    ALTER TABLE "StockTransactionItem" ADD CONSTRAINT "StockTransactionItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockActivityLog_labId_fkey' AND conrelid = '"StockActivityLog"'::regclass) THEN
    ALTER TABLE "StockActivityLog" ADD CONSTRAINT "StockActivityLog_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockActivityLog_itemId_fkey' AND conrelid = '"StockActivityLog"'::regclass) THEN
    ALTER TABLE "StockActivityLog" ADD CONSTRAINT "StockActivityLog_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabAttendance_labId_fkey' AND conrelid = '"LabAttendance"'::regclass) THEN
    ALTER TABLE "LabAttendance" ADD CONSTRAINT "LabAttendance_labId_fkey" FOREIGN KEY ("labId") REFERENCES "LabWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabAttendance_userId_fkey' AND conrelid = '"LabAttendance"'::regclass) THEN
    ALTER TABLE "LabAttendance" ADD CONSTRAINT "LabAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabAttendance_markedById_fkey' AND conrelid = '"LabAttendance"'::regclass) THEN
    ALTER TABLE "LabAttendance" ADD CONSTRAINT "LabAttendance_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- The live classes feature was removed from the schema without a migration.
-- Its tables are dropped only if they hold no data; otherwise they are kept.
DO $$
DECLARE
  name TEXT;
  found BOOLEAN;
BEGIN
  FOREACH name IN ARRAY ARRAY['LiveClass', 'LiveClassAttendance', 'LiveClassEnrollment', 'LiveClassWebhookEvent'] LOOP
    IF to_regclass(format('%I', name)) IS NOT NULL THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I)', name) INTO found;
      IF found THEN
        RAISE NOTICE 'Keeping live class tables: % has data.', name;
        RETURN;
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'Payment' AND column_name = 'liveClassId'
  ) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM "Payment" WHERE "liveClassId" IS NOT NULL)' INTO found;
    IF found THEN
      RAISE NOTICE 'Keeping live class tables: some payments refer to them.';
      RETURN;
    END IF;
    -- Also removes the column's index and foreign key.
    ALTER TABLE "Payment" DROP COLUMN "liveClassId";
  END IF;

  DROP TABLE IF EXISTS "LiveClass", "LiveClassAttendance", "LiveClassEnrollment", "LiveClassWebhookEvent";
  DROP TYPE IF EXISTS "AttendanceStatus";
  DROP TYPE IF EXISTS "LiveClassEnrollmentStatus";
  DROP TYPE IF EXISTS "LiveClassStatus";
END $$;

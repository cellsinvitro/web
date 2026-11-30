-- The next migration alters this table, which no earlier migration created.
-- Does nothing where the table already exists.

CREATE TABLE IF NOT EXISTS "ResourceLibrarySetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "price" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourceLibrarySetting_pkey" PRIMARY KEY ("id")
);

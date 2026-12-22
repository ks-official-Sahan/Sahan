-- CreateTable
CREATE TABLE "health_state" (
    "key" TEXT NOT NULL,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "alertState" TEXT,
    "alertedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "health_state_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ai_strict_counters" (
    "providerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "requests" BIGINT NOT NULL DEFAULT 0,
    "tokens" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_strict_counters_pkey" PRIMARY KEY ("providerId","kind","windowStart")
);

-- CreateIndex
CREATE INDEX "ai_strict_counters_kind_windowStart_idx" ON "ai_strict_counters"("kind", "windowStart");

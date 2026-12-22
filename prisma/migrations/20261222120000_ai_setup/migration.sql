-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "stepUpAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ai_config_versions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "summary" TEXT,
    "reason" TEXT NOT NULL,
    "authorId" TEXT,
    "authorEmail" TEXT,
    "authorRole" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_config_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_credentials" (
    "providerId" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "hints" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_credentials_pkey" PRIMARY KEY ("providerId")
);

-- CreateTable
CREATE TABLE "ai_provider_state" (
    "providerId" TEXT NOT NULL,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastOkAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "lastError" TEXT,
    "checkedAt" TIMESTAMP(3),
    "models" JSONB,
    "modelsAt" TIMESTAMP(3),

    CONSTRAINT "ai_provider_state_pkey" PRIMARY KEY ("providerId")
);

-- CreateTable
CREATE TABLE "ai_provider_incidents" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "ai_provider_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_requests" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "model" TEXT,
    "effort" TEXT,
    "result" TEXT NOT NULL,
    "errorClass" TEXT,
    "ms" INTEGER NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "costMicros" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage_daily" (
    "day" DATE NOT NULL,
    "providerId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" BIGINT NOT NULL DEFAULT 0,
    "outputTokens" BIGINT NOT NULL DEFAULT 0,
    "costMicros" BIGINT NOT NULL DEFAULT 0,
    "unpriced" INTEGER NOT NULL DEFAULT 0,
    "ms" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ai_usage_daily_pkey" PRIMARY KEY ("day","providerId","model","purpose")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_config_versions_version_key" ON "ai_config_versions"("version");

-- CreateIndex
CREATE INDEX "ai_provider_incidents_providerId_endedAt_idx" ON "ai_provider_incidents"("providerId", "endedAt");

-- CreateIndex
CREATE INDEX "ai_requests_createdAt_idx" ON "ai_requests"("createdAt");

-- CreateIndex
CREATE INDEX "ai_requests_providerId_purpose_createdAt_idx" ON "ai_requests"("providerId", "purpose", "createdAt");

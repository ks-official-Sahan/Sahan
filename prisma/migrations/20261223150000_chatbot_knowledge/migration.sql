-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN     "answered" BOOLEAN,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "ratedAt" TIMESTAMP(3),
ADD COLUMN     "rating" INTEGER,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "search" TEXT,
ADD COLUMN     "searchNote" TEXT,
ADD COLUMN     "sources" JSONB;

-- CreateTable
CREATE TABLE "knowledge_parts" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "part" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "url" TEXT,
    "core" BOOLEAN NOT NULL DEFAULT false,
    "hash" TEXT NOT NULL,
    "blockedReason" TEXT,
    "embedding" REAL[] DEFAULT ARRAY[]::REAL[],
    "embeddingModel" TEXT,
    "embeddedHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_sources" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "included" BOOLEAN NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draft_answers" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL DEFAULT '',
    "origin" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "inquiryId" TEXT,
    "groupKey" TEXT,
    "askCount" INTEGER NOT NULL DEFAULT 0,
    "dismissedCount" INTEGER,
    "trainingEntryId" TEXT,
    "createdById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "draft_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_test_questions" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "lastResult" JSONB,
    "lastRunAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_test_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_daily_counts" (
    "day" DATE NOT NULL,
    "replies" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "chat_daily_counts_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE INDEX "knowledge_parts_core_idx" ON "knowledge_parts"("core");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_parts_kind_refId_part_key" ON "knowledge_parts"("kind", "refId", "part");

-- CreateIndex
CREATE UNIQUE INDEX "training_sources_kind_refId_key" ON "training_sources"("kind", "refId");

-- CreateIndex
CREATE UNIQUE INDEX "draft_answers_groupKey_key" ON "draft_answers"("groupKey");

-- CreateIndex
CREATE INDEX "draft_answers_state_createdAt_idx" ON "draft_answers"("state", "createdAt");

-- CreateIndex
CREATE INDEX "draft_answers_inquiryId_idx" ON "draft_answers"("inquiryId");

-- CreateIndex
CREATE INDEX "chat_test_questions_position_idx" ON "chat_test_questions"("position");

-- CreateIndex
CREATE INDEX "chat_sessions_updatedAt_idx" ON "chat_sessions"("updatedAt");

-- CreateIndex
CREATE INDEX "chat_messages_role_answered_createdAt_idx" ON "chat_messages"("role", "answered", "createdAt");

-- CreateIndex
CREATE INDEX "chat_messages_role_rating_createdAt_idx" ON "chat_messages"("role", "rating", "createdAt");


-- Text search over the Knowledge. Queries must use this exact expression to use the index.
CREATE INDEX "knowledge_parts_search_idx" ON "knowledge_parts" USING GIN (to_tsvector('english'::regconfig, "title" || ' ' || "text"));

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "fromQueue" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "blog_writing_sessions" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "topicId" TEXT,
    "brief" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "tone" TEXT NOT NULL,
    "length" TEXT NOT NULL,
    "model" JSONB,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "claimToken" TEXT,
    "claimedSectionId" TEXT,
    "claimUntil" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blog_writing_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_writing_sections" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "heading" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "html" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "writtenBy" TEXT,
    "error" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blog_writing_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_topics" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "length" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "error" TEXT,
    "postId" TEXT,
    "startedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blog_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_topic_starts" (
    "day" DATE NOT NULL,
    "topicId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blog_topic_starts_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE UNIQUE INDEX "blog_writing_sessions_postId_key" ON "blog_writing_sessions"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "blog_writing_sessions_topicId_key" ON "blog_writing_sessions"("topicId");

-- CreateIndex
CREATE INDEX "blog_writing_sections_sessionId_position_idx" ON "blog_writing_sections"("sessionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "blog_topics_postId_key" ON "blog_topics"("postId");

-- CreateIndex
CREATE INDEX "blog_topics_state_position_idx" ON "blog_topics"("state", "position");

-- AddForeignKey
ALTER TABLE "blog_writing_sessions" ADD CONSTRAINT "blog_writing_sessions_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "blog_topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_writing_sections" ADD CONSTRAINT "blog_writing_sections_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "blog_writing_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


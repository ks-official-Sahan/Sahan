-- AlterTable
ALTER TABLE "feedback" ADD COLUMN     "invited" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "feedback_invites" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "note" TEXT,
    "serviceGroupId" TEXT,
    "createdById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "feedbackId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feedback_invites_tokenHash_key" ON "feedback_invites"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "feedback_invites_feedbackId_key" ON "feedback_invites"("feedbackId");

-- CreateIndex
CREATE INDEX "feedback_invites_createdAt_idx" ON "feedback_invites"("createdAt");

-- CreateIndex
CREATE INDEX "feedback_invites_email_idx" ON "feedback_invites"("email");

-- AddForeignKey
ALTER TABLE "feedback_invites" ADD CONSTRAINT "feedback_invites_serviceGroupId_fkey" FOREIGN KEY ("serviceGroupId") REFERENCES "service_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_invites" ADD CONSTRAINT "feedback_invites_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "feedback"("id") ON DELETE SET NULL ON UPDATE CASCADE;


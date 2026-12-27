-- CreateTable
CREATE TABLE "media_moves" (
    "id" TEXT NOT NULL,
    "fromAccountId" TEXT,
    "toAccountId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'running',
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_move_items" (
    "id" TEXT NOT NULL,
    "moveId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "fromProvider" "MediaProvider" NOT NULL,
    "fromAccountId" TEXT NOT NULL,
    "fromPublicId" TEXT NOT NULL,
    "fromUrl" TEXT NOT NULL,
    "toPublicId" TEXT,
    "toUrl" TEXT,
    "sha256" TEXT,
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "openKey" TEXT,
    "claimToken" TEXT,
    "claimedUntil" TIMESTAMP(3),
    "switchedAt" TIMESTAMP(3),
    "cleanAfter" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_move_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "media_moves_createdAt_idx" ON "media_moves"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "media_move_items_openKey_key" ON "media_move_items"("openKey");

-- CreateIndex
CREATE INDEX "media_move_items_moveId_state_idx" ON "media_move_items"("moveId", "state");

-- CreateIndex
CREATE INDEX "media_move_items_cleanAfter_idx" ON "media_move_items"("cleanAfter");

-- CreateIndex
CREATE INDEX "media_move_items_switchedAt_idx" ON "media_move_items"("switchedAt");

-- AddForeignKey
ALTER TABLE "media_move_items" ADD CONSTRAINT "media_move_items_moveId_fkey" FOREIGN KEY ("moveId") REFERENCES "media_moves"("id") ON DELETE CASCADE ON UPDATE CASCADE;


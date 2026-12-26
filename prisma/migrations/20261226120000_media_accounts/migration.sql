-- CreateEnum
CREATE TYPE "MediaOrigin" AS ENUM ('UPLOAD', 'SITE');

-- AlterEnum
ALTER TYPE "MediaKind" ADD VALUE 'AUDIO';

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "origin" "MediaOrigin" NOT NULL DEFAULT 'UPLOAD';

-- CreateTable
CREATE TABLE "media_accounts" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "sealed" TEXT NOT NULL,
    "hints" JSONB NOT NULL,
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "storageCapBytes" BIGINT,
    "creditCap" DOUBLE PRECISION,
    "testedAt" TIMESTAMP(3),
    "testPassed" BOOLEAN,
    "testFailedStep" TEXT,
    "measuredAt" TIMESTAMP(3),
    "measuredBytes" BIGINT,
    "measurement" JSONB,
    "measurementState" JSONB,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_upload_chains" (
    "type" TEXT NOT NULL,
    "accountIds" TEXT[],
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_upload_chains_pkey" PRIMARY KEY ("type")
);

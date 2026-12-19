-- Rotation with an overlap: the rotated-out secret, sealed like the current one,
-- stays valid until "previousSecretUntil". Both NULL means no overlap is running.
ALTER TABLE "api_clients" ADD COLUMN "previousSecretCipher" TEXT;
ALTER TABLE "api_clients" ADD COLUMN "previousSecretUntil" TIMESTAMP(3);

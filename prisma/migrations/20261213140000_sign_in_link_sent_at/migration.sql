-- AlterTable: when each account was last given a sign-in link, for the
-- automatic renewal cron. Existing rows default to now, so the first
-- renewals go out one link lifetime after deploy, not all at once.
ALTER TABLE "users" ADD COLUMN "signInLinkSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill from the audit trail: the last emailed link per account, only
-- where that link may still be valid (14 days, the default lifetime). Older
-- ones keep the deploy time, so the first run sends no burst of renewals.
-- Uses the (entityType, entityId) index on audit_logs.
UPDATE "users" AS u
SET "signInLinkSentAt" = a.sent_at
FROM (
  SELECT "entityId", MAX("createdAt") AS sent_at
  FROM "audit_logs"
  WHERE "action" = 'auth.sign_in_link.sent' AND "entityType" = 'User' AND "entityId" IS NOT NULL
  GROUP BY "entityId"
  HAVING MAX("createdAt") > CURRENT_TIMESTAMP - INTERVAL '14 days'
) AS a
WHERE u."id" = a."entityId";

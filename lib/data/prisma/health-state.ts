import type { DbClient } from "./client";
import { table } from "./raw";
import type { HealthRow, HealthStateRepo } from "../health-state";

export function healthStateRepo(client: DbClient): HealthStateRepo {
  return {
    async step(key, at, decide) {
      await client.$executeRaw`INSERT INTO ${table("health_state")} ("key") VALUES (${key}) ON CONFLICT ("key") DO NOTHING`;
      // FOR UPDATE: a second run on the same key waits here until this transaction ends.
      const [row] = await client.$queryRaw<HealthRow[]>`SELECT "consecutiveFailures", "alertState" FROM ${table("health_state")} WHERE "key" = ${key} FOR UPDATE`;
      const { next, result } = decide({ consecutiveFailures: row.consecutiveFailures, alertState: row.alertState });
      await client.$executeRaw`UPDATE ${table("health_state")} SET "consecutiveFailures" = ${next.consecutiveFailures}, "alertState" = ${next.alertState}, "lastError" = ${next.lastError}, "checkedAt" = ${at} WHERE "key" = ${key}`;
      return result;
    },

    async claim(key, at) {
      const written = await client.$executeRaw`INSERT INTO ${table("health_state")} ("key", "alertState", "alertedAt") VALUES (${key}, 'sent', ${at}) ON CONFLICT ("key") DO NOTHING`;
      return written === 1;
    },

    async release(key) {
      await client.$executeRaw`DELETE FROM ${table("health_state")} WHERE "key" = ${key}`;
    },

    async claimClock(key, at, everyMs) {
      const due = new Date(at.getTime() - everyMs);
      const written = await client.$executeRaw`INSERT INTO ${table("health_state")} AS h ("key", "checkedAt") VALUES (${key}, ${at})
        ON CONFLICT ("key") DO UPDATE SET "checkedAt" = EXCLUDED."checkedAt"
        WHERE h."checkedAt" IS NULL OR h."checkedAt" <= ${due}`;
      return written === 1;
    },
  };
}

import { randomUUID } from "node:crypto";

import { applyOutcome, type Outcome } from "@sahan-sac/ai-core/incidents";

import type { AiIncidentRepo, OpenIncident, OutcomeSource } from "../ai-incidents";
import type { DbClient } from "./client";
import { table } from "./raw";

// Raw SQL on purpose: the row lock in recordOutcome is the serialization, and the same statements run
// on a plain pg connection in ai-incidents.concurrency.test.ts.

export function aiIncidentRepo(client: DbClient): AiIncidentRepo {
  return {
    async recordOutcome(providerId: string, outcome: Outcome, at: Date, source: OutcomeSource) {
      await client.$executeRaw`INSERT INTO ${table("ai_provider_state")} ("providerId") VALUES (${providerId}) ON CONFLICT ("providerId") DO NOTHING`;
      // FOR UPDATE: a second outcome for this Provider waits here until this transaction commits, then reads what this one wrote.
      const [locked] = await client.$queryRaw<Array<{ consecutiveFailures: number; lastError: string | null }>>`SELECT "consecutiveFailures", "lastError" FROM ${table("ai_provider_state")} WHERE "providerId" = ${providerId} FOR UPDATE`;
      const [open] = await client.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM ${table("ai_provider_incidents")} WHERE "providerId" = ${providerId} AND "endedAt" IS NULL LIMIT 1`;
      const step = applyOutcome({ failures: locked?.consecutiveFailures ?? 0, open: open !== undefined, lastError: locked?.lastError ?? null }, outcome, source);

      const ok = outcome.ok;
      const errorClass = outcome.ok ? null : outcome.errorClass;
      const isCheck = source === "check";
      await client.$executeRaw`UPDATE ${table("ai_provider_state")} SET
        "consecutiveFailures" = ${step.failures},
        "lastOkAt" = CASE WHEN ${ok}::boolean THEN ${at}::timestamp ELSE "lastOkAt" END,
        "lastFailureAt" = CASE WHEN ${ok}::boolean THEN "lastFailureAt" ELSE ${at}::timestamp END,
        "lastError" = CASE WHEN ${ok}::boolean THEN "lastError" ELSE ${errorClass}::text END,
        "checkedAt" = CASE WHEN ${isCheck}::boolean THEN ${at}::timestamp ELSE "checkedAt" END
        WHERE "providerId" = ${providerId}`;

      if (step.transition === "opened") {
        await client.$executeRaw`INSERT INTO ${table("ai_provider_incidents")} ("id", "providerId", "startedAt", "lastError") VALUES (${randomUUID()}, ${providerId}, ${at}, ${errorClass})`;
      }
      if (step.transition === "closed") {
        await client.$executeRaw`UPDATE ${table("ai_provider_incidents")} SET "endedAt" = ${at} WHERE "providerId" = ${providerId} AND "endedAt" IS NULL`;
      }
      return step.transition;
    },

    async open(): Promise<OpenIncident[]> {
      return client.$queryRaw<OpenIncident[]>`SELECT "providerId", "startedAt", "lastError" FROM ${table("ai_provider_incidents")} WHERE "endedAt" IS NULL ORDER BY "startedAt" ASC`;
    },

    async pruneClosedBefore(before: Date) {
      return client.$executeRaw`DELETE FROM ${table("ai_provider_incidents")} WHERE "endedAt" IS NOT NULL AND "endedAt" < ${before}`;
    },
  };
}

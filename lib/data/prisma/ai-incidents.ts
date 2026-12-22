import type { Outcome } from "@sahan-sac/ai-core/incidents";
import { applyOutcome } from "@sahan-sac/ai-core/incidents";

import type { AiIncidentRepo, OpenIncident } from "../ai-incidents";
import type { DbClient } from "./client";
import { table } from "./raw";

export function aiIncidentRepo(client: DbClient): AiIncidentRepo {
  return {
    async recordOutcome(providerId, outcome, at, source) {
      await client.aiProviderState.upsert({ where: { providerId }, create: { providerId }, update: {} });
      // The row lock is the serialization: a second outcome for this Provider waits here
      // until this transaction commits, then reads the failures and incident this one wrote.
      const [locked] = await client.$queryRaw<Array<{ consecutiveFailures: number; lastError: string | null }>>`SELECT "consecutiveFailures", "lastError" FROM ${table("ai_provider_state")} WHERE "providerId" = ${providerId} FOR UPDATE`;
      const open = await client.aiProviderIncident.findFirst({ where: { providerId, endedAt: null }, select: { id: true } });
      const step = applyOutcome({ failures: locked?.consecutiveFailures ?? 0, open: open !== null, lastError: locked?.lastError ?? null }, outcome, source);
      await client.aiProviderState.update({
        where: { providerId },
        data: {
          consecutiveFailures: step.failures,
          ...(outcome.ok ? { lastOkAt: at } : { lastFailureAt: at, lastError: outcome.errorClass }),
          ...(source === "check" ? { checkedAt: at } : {}),
        },
      });
      if (step.transition === "opened") {
        await client.aiProviderIncident.create({ data: { providerId, startedAt: at, lastError: outcome.ok ? null : outcome.errorClass } });
      }
      if (step.transition === "closed") {
        await client.aiProviderIncident.updateMany({ where: { providerId, endedAt: null }, data: { endedAt: at } });
      }
      return step.transition;
    },

    async open(): Promise<OpenIncident[]> {
      const rows = await client.aiProviderIncident.findMany({ where: { endedAt: null }, orderBy: { startedAt: "asc" }, select: { providerId: true, startedAt: true, lastError: true } });
      return rows;
    },

    async pruneClosedBefore(before) {
      const { count } = await client.aiProviderIncident.deleteMany({ where: { endedAt: { lt: before } } });
      return count;
    },
  };
}

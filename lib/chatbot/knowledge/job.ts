import "server-only";

import { invalidate } from "@/lib/cache/invalidate";
import { forTraining } from "@/lib/cache/plan";
import { repos } from "@/lib/data";
import type { KnowledgeKind } from "@/lib/data/knowledge";
import { log } from "@/lib/log";

import { prepareKnowledge } from "../voyage/prepare";
import { rebuildKnowledge } from "./sync";

/** The daily check (inside housekeeping), "Refresh now", and the follow-up of a restore. Then prepares changed parts for Voyage (#171). Never throws. */
export async function knowledgeRebuildJob(
  rebuild: () => Promise<{ changed: number; failed: KnowledgeKind[] }> = rebuildKnowledge,
  prepare: (startedAt: number) => Promise<unknown> = prepareKnowledge,
): Promise<{ changed: number; error?: string }> {
  const startedAt = Date.now();
  const result = await rebuildAll(rebuild);
  await prepare(startedAt);
  return result;
}

async function rebuildAll(rebuild: () => Promise<{ changed: number; failed: KnowledgeKind[] }>): Promise<{ changed: number; error?: string }> {
  try {
    const { changed, failed } = await rebuild();
    if (changed > 0) {
      await invalidate(forTraining());
      log.info("knowledge check: corrected originals", { count: changed });
    }
    return { changed, ...(failed.length > 0 ? { error: `Knowledge not refreshed: ${failed.join(", ")}` } : {}) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    log.error("knowledge check failed", { error: name });
    return { changed: 0, error: name };
  }
}

/** The first fill after a deploy: one small query on every monitor pass, and a rebuild only while there is no owner part. Never throws. */
export async function fillKnowledgeOnce(client: { knowledge: Pick<typeof repos.knowledge, "states"> } = repos, run: () => Promise<unknown> = knowledgeRebuildJob): Promise<void> {
  try {
    if ((await client.knowledge.states("owner")).length === 0) await run();
  } catch (error) {
    log.error("knowledge first fill failed", { error: error instanceof Error ? error.name : "unknown" });
  }
}

import "server-only";

import { repos, withTx } from "@/lib/data";
import type { KnowledgeRepo } from "@/lib/data/knowledge";
import { log } from "@/lib/log";

import { embed, tokenBound, VOYAGE_MODEL, voyageUnavailable, type EmbedResult, type VoyageFailure, type VoyageUnavailable } from "./client";

// Prepares the public Knowledge for search by meaning (#171): asks Voyage for the vector of every
// usable part that has none for its present text. Runs after each Knowledge check, and stops at the
// first failure, except for a text that Voyage refuses: that part is skipped in this run. What is
// left waits for the next run. Text search finds those parts meanwhile.

/** Tokens reserved per request at most. Small, so a refused or lost request costs little and a low per-minute limit still lets one through. */
const BATCH_TOKENS = 8_000;
const BATCH_PARTS = 40;
const REQUEST_TIMEOUT_MS = 10_000;
/** No request starts this long after the job did: the function ends at 60 seconds. */
const START_BUDGET_MS = 35_000;
/** This many refused texts and nothing saved: the request is at fault, not the texts. */
const MAX_REFUSED = 10;
/** The clock and the last result in health_state. */
const STATE_KEY = "voyage:prepare";
/** Longer than a run can last, so two runs never send the same parts. */
const CLAIM_MS = 60_000;

export type VoyageWaiting = VoyageFailure | "not_started";

export interface PrepareDeps {
  unavailable: () => Promise<VoyageUnavailable | null>;
  knowledge: Pick<KnowledgeRepo, "toEmbed" | "saveEmbeddings">;
  embed: (texts: readonly string[]) => Promise<EmbedResult>;
  /** False while another run may still be working. */
  claim: (at: Date) => Promise<boolean>;
  /** Keeps why the run stopped early, or null when it did not. */
  record: (at: Date, reason: VoyageFailure | null) => Promise<void>;
  now: () => number;
}

const realDeps: PrepareDeps = {
  unavailable: () => voyageUnavailable(),
  knowledge: repos.knowledge,
  embed: (texts) => embed({ texts, type: "document", timeoutMs: REQUEST_TIMEOUT_MS }),
  claim: (at) => repos.healthState.claimClock(STATE_KEY, at, CLAIM_MS),
  record: (at, reason) => withTx((tx) => tx.healthState.step(STATE_KEY, at, () => ({ next: { consecutiveFailures: 0, alertState: null, lastError: reason }, result: undefined }))),
  now: Date.now,
};

const textOf = (part: { title: string; text: string }) => `${part.title}\n${part.text}`;

/** Prepares what it can. `startedAt` is when the surrounding job started. Never throws; without Voyage it does nothing. Returns how many parts were saved. */
export async function prepareKnowledge(startedAt = Date.now(), deps: PrepareDeps = realDeps): Promise<number> {
  let saved = 0;
  try {
    if (await deps.unavailable()) return 0;
    let claimed = false;
    let stopped: VoyageFailure | null = null;
    const skipped = new Set<string>();
    // Parts of a refused request, sent one at a time to find the one at fault.
    const alone = new Set<string>();
    while (!stopped && deps.now() - startedAt < START_BUDGET_MS) {
      // Skipped parts stay first in line.
      const waiting = (await deps.knowledge.toEmbed(VOYAGE_MODEL, BATCH_PARTS + skipped.size)).filter(({ id }) => !skipped.has(id));
      if (waiting.length === 0) break;
      if (!claimed && !(await deps.claim(new Date(deps.now())))) return 0;
      claimed = true;

      // One part always fits: parts are far smaller than a request.
      let size = 1;
      while (!alone.has(waiting[0].id) && size < waiting.length && !alone.has(waiting[size].id) && tokenBound(waiting.slice(0, size + 1).map(textOf)) <= BATCH_TOKENS) size += 1;
      const batch = waiting.slice(0, size);
      const result = await deps.embed(batch.map(textOf));
      if (!result.ok && result.textRefused) {
        if (batch.length > 1) for (const { id } of batch) alone.add(id);
        else skipped.add(batch[0].id);
        if (saved === 0 && skipped.size >= MAX_REFUSED) stopped = result.reason;
        continue;
      }
      if (!result.ok) {
        stopped = result.reason;
        break;
      }
      const rows = batch.flatMap(({ id, hash }, index) => {
        const embedding = result.vectors[index];
        return embedding ? [{ id, hash, embedding }] : [];
      });
      saved += await deps.knowledge.saveEmbeddings(VOYAGE_MODEL, rows);
      // The parts without a vector are first in line again: asking now would repeat the same request.
      if (rows.length < batch.length) stopped = "bad_reply";
    }
    if (claimed) await deps.record(new Date(deps.now()), stopped ?? (skipped.size > 0 ? "rejected" : null));
    if (saved > 0) log.info("knowledge prepared for voyage", { count: saved });
  } catch (error) {
    // The name only: a database error message can quote the row it failed on.
    log.error("knowledge preparation failed", { error: error instanceof Error ? error.name : "unknown" });
  }
  return saved;
}

export interface VoyagePreparation {
  /** Parts the chatbot may use, and how many of them are ready for search by meaning. */
  total: number;
  ready: number;
  /** Why parts are not ready, or null when nothing waits. */
  waiting: VoyageWaiting | null;
}

/** For the admin panel. */
export async function voyagePreparation(): Promise<VoyagePreparation> {
  const [counts, unavailable, last] = await Promise.all([repos.knowledge.embeddedCount(VOYAGE_MODEL), voyageUnavailable(), repos.healthState.lastError(STATE_KEY)]);
  const waiting = unavailable ?? (counts.ready < counts.total ? ((last as VoyageFailure | null) ?? "not_started") : null);
  return { ...counts, waiting };
}

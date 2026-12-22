import { outcomeOf, type Outcome } from "@sahan-sac/ai-core/incidents";

import { log } from "@/lib/log";

import type { OutcomeSource } from "@/lib/data/ai-incidents";
import type { Repos } from "@/lib/data/repos";

// Provider outcomes into incidents (#144). Pure selection plus one transaction per
// batch. Each Provider's row is locked by the repository, so two batches for one
// Provider never interleave: the second sees the first's failures and incident.

/** The part of the repositories a transaction here needs. */
export type HealthTx = Pick<Repos, "aiIncidents" | "healthState">;
/** Runs `fn` in one transaction (withTx in production). */
export type Transact = <T>(fn: (tx: HealthTx) => Promise<T>) => Promise<T>;

export interface ProviderOutcome {
  providerId: string;
  outcome: Outcome;
}

/** The outcomes of one run's attempts that say something about a Provider's health. Cancelled ones are not in `attempts`. */
export function attemptOutcomes(attempts: ReadonlyArray<{ group?: string; provider: string; ok: boolean; errorClass?: string }>): ProviderOutcome[] {
  const out: ProviderOutcome[] = [];
  for (const attempt of attempts) {
    const outcome = outcomeOf(attempt.ok, attempt.errorClass);
    if (outcome) out.push({ providerId: attempt.group ?? attempt.provider, outcome });
  }
  return out;
}

/**
 * Applies each Provider's outcomes, in order, in that Provider's own short transaction. A transaction locks one
 * Provider's row, so two batches that name the same Providers in another order cannot wait on each other. A failed
 * transaction is logged by name and does not stop the others. Returns the transitions, for logging only.
 */
export async function recordOutcomes(
  outcomes: readonly ProviderOutcome[],
  at: Date,
  source: OutcomeSource,
  transact: Transact,
): Promise<Array<{ providerId: string; transition: "opened" | "closed" }>> {
  const byProvider = new Map<string, Outcome[]>();
  for (const { providerId, outcome } of outcomes) byProvider.set(providerId, [...(byProvider.get(providerId) ?? []), outcome]);
  const transitions: Array<{ providerId: string; transition: "opened" | "closed" }> = [];
  for (const [providerId, list] of byProvider) {
    try {
      const applied = await transact(async (tx) => {
        const out: Array<{ providerId: string; transition: "opened" | "closed" }> = [];
        for (const outcome of list) {
          const transition = await tx.aiIncidents.recordOutcome(providerId, outcome, at, source);
          if (transition) out.push({ providerId, transition });
        }
        return out;
      });
      transitions.push(...applied);
    } catch (error) {
      log.warn("provider outcome not recorded", { provider: providerId, error: error instanceof Error ? error.name : "unknown" });
    }
  }
  return transitions;
}

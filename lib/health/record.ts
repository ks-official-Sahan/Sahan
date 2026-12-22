import { outcomeOf, type Outcome } from "@sahan-sac/ai-core/incidents";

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

/** Applies the outcomes in order, in one transaction. Returns the transitions, for logging only. */
export async function recordOutcomes(
  outcomes: readonly ProviderOutcome[],
  at: Date,
  source: OutcomeSource,
  transact: Transact,
): Promise<Array<{ providerId: string; transition: "opened" | "closed" }>> {
  if (outcomes.length === 0) return [];
  return transact(async (tx) => {
    const transitions: Array<{ providerId: string; transition: "opened" | "closed" }> = [];
    for (const { providerId, outcome } of outcomes) {
      const transition = await tx.aiIncidents.recordOutcome(providerId, outcome, at, source);
      if (transition) transitions.push({ providerId, transition });
    }
    return transitions;
  });
}

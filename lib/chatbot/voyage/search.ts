import "server-only";

import { AI_COOLDOWN_MS, sharedAiHealth, type AiHealth } from "@sahan-sac/ai-core/providers";
import { searchText } from "@sahan-sac/chat-kit/retrieve";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import type { KnowledgeMatch, KnowledgeVectors } from "@/lib/data/knowledge";
import { knowledgeVectors } from "@/lib/data/knowledge-reader";
import { log } from "@/lib/log";
import { databaseResting } from "@/lib/neon/rest";

import { redactQuestion, REMOVED } from "../improve/redact";
import { embed, VOYAGE_MODEL, voyageUnavailable, type EmbedResult, type VoyageFailure, type VoyageUnavailable } from "./client";

// Finds the Knowledge parts whose meaning is close to a visitor's question (#172). Never throws:
// when it cannot answer, it says why, and findParts uses the text search that ran beside it.

/** For Voyage's reply alone. It normally takes a fraction of this. */
const QUESTION_TIMEOUT_MS = 1_500;
/** For everything, with the limit's reservation and correction and the comparison in the database. A visitor waits on this. */
const SEARCH_TIMEOUT_MS = 2_500;
/** shortcut: parts below this cosine count as another subject. An estimate, not measured on real questions; tune it if Voyage sends unrelated parts or misses good ones. */
const MIN_CLOSENESS = 0.4;
/** Voyage's place in the shared health record. It is not a Provider of any Chain. */
const HEALTH_KEY = "voyage";

type Skipped = VoyageFailure | "saving" | "resting" | "private" | "not_prepared" | "error";

/** Stored with the reply and shown to the team as it is. Never holds anything of the question. */
const NOTES: Record<Skipped, string> = {
  no_key: "Voyage has no key",
  not_allowed: "Voyage is not allowed by a developer",
  unreadable: "Voyage's settings could not be read",
  limit_reached: "Voyage's strict limit has no room",
  rate_limited: "Voyage asked for fewer requests",
  rejected: "Voyage did not accept the request",
  timed_out: "Search with Voyage took too long",
  failed: "The request to Voyage failed",
  bad_reply: "Voyage's reply was not usable",
  saving: "The database is resting to save its free allowance. Voyage's vectors and its limit are stored there, so only the text search ran",
  resting: "Voyage is resting after a failed request",
  private: "The question may hold a secret or personal details, so it was not sent to Voyage",
  not_prepared: "No Knowledge part is prepared for Voyage yet",
  error: "Search with Voyage failed",
};

/** How long no question goes to Voyage after a failure. A refused key needs a person, so it rests longer. */
const REST_MS: Partial<Record<Skipped, number>> = {
  timed_out: AI_COOLDOWN_MS,
  failed: AI_COOLDOWN_MS,
  bad_reply: AI_COOLDOWN_MS,
  rate_limited: AI_COOLDOWN_MS,
  rejected: AI_COOLDOWN_MS * 10,
};

export type VoyageAnswer =
  | {
      ok: true;
      /** Close to the question itself, closest first. */
      own: KnowledgeMatch[];
      /** Close to the question read together with the last turns. Empty for a first question. */
      around: KnowledgeMatch[];
    }
  | { ok: false; note: string };

export interface VoyageSearchDeps {
  embed: (texts: readonly string[]) => Promise<EmbedResult>;
  unavailable: () => Promise<VoyageUnavailable | null>;
  /**
   * True while the database rests (lib/neon/rest.ts). A search with Voyage reads the vectors there and counts
   * its strict limit there, so it is skipped before anything is read or sent. The text search over the saved
   * copy of the Knowledge (lib/data/knowledge-reader.ts) answers the question.
   */
  saving?: () => Promise<boolean>;
  vectors: KnowledgeVectors;
  health: Pick<AiHealth, "cooldownUntil">;
  now: () => number;
  timeoutMs: number;
}

const realDeps: VoyageSearchDeps = {
  embed: (texts) => embed({ texts, type: "query", timeoutMs: QUESTION_TIMEOUT_MS }),
  unavailable: () => voyageUnavailable(),
  saving: () => databaseResting("chat"),
  vectors: knowledgeVectors,
  health: sharedAiHealth,
  now: Date.now,
  timeoutMs: SEARCH_TIMEOUT_MS,
};

/** The text as it may leave the site, or null when it holds a secret or a personal detail. */
function sendable(text: string): string | null {
  const clean = redactQuestion(text);
  // What was recognised is a sign of more that was not, so such a text is not sent even with the detail removed.
  return clean && !clean.includes(REMOVED) ? clean : null;
}

const skip = (reason: Skipped): VoyageAnswer => ({ ok: false, note: NOTES[reason] });

/** `turns`: the conversation before the question, oldest first. */
export async function voyageSearch(question: string, turns: readonly ChatTurn[], limit: number, deps: VoyageSearchDeps = realDeps): Promise<VoyageAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<VoyageAnswer>((resolve) => {
    timer = setTimeout(() => resolve(skip("timed_out")), deps.timeoutMs);
  });
  // A search given up here still runs on, so the strict limit is corrected and Voyage's health is kept.
  return Promise.race([search(question, turns, limit, deps), late]).finally(() => clearTimeout(timer));
}

async function search(question: string, turns: readonly ChatTurn[], limit: number, deps: VoyageSearchDeps): Promise<VoyageAnswer> {
  try {
    const asked = sendable(question);
    if (!asked) return skip("private");
    if ((deps.health.cooldownUntil.get(HEALTH_KEY) ?? 0) > deps.now()) return skip("resting");
    if (await deps.saving?.()) return skip("saving");
    // Without a vector to compare with, the question would leave the site for nothing.
    const { ready } = await deps.vectors.embeddedCount(VOYAGE_MODEL);
    if (ready === 0) return skip((await deps.unavailable()) ?? "not_prepared");

    // A turn that may not be sent is left out: the question can still be searched.
    const sent = turns.flatMap((turn) => {
      const content = sendable(turn.content);
      return content ? [{ ...turn, content }] : [];
    });
    const result = await deps.embed(sent.length > 0 ? [asked, searchText(asked, sent)] : [asked]);
    const reason = !result.ok ? result.reason : result.vectors[0] ? null : "bad_reply";
    if (reason) {
      const rest = REST_MS[reason];
      if (rest) deps.health.cooldownUntil.set(HEALTH_KEY, deps.now() + rest);
      return skip(reason);
    }
    deps.health.cooldownUntil.delete(HEALTH_KEY);

    const vectors = result.ok ? result.vectors : [];
    const [own = [], around = []] = await Promise.all(
      vectors.map(async (vector) => (vector ? (await deps.vectors.nearest(VOYAGE_MODEL, vector, limit)).filter(({ rank }) => rank >= MIN_CLOSENESS) : [])),
    );
    return { ok: true, own, around };
  } catch (error) {
    // The name only: a database error message can quote what it was given.
    log.warn("voyage search failed", { error: error instanceof Error ? error.name : "unknown" });
    return skip("error");
  }
}

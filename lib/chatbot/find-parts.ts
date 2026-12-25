import "server-only";

import { fitParts, matchesQuestion, questionWords, searchText } from "@sahan-sac/chat-kit/retrieve";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import type { KnowledgeKind, KnowledgeMatch, KnowledgePartRow, KnowledgeReader } from "@/lib/data/knowledge";
import { knowledgeReader } from "@/lib/data/knowledge-reader";

import { VOYAGE_MODEL } from "./voyage/client";
import { voyageSearch, type VoyageAnswer } from "./voyage/search";

// Chooses what the chatbot is told for one question: the core parts, always, and
// the parts the search found. Everything after the search (order, size, what
// counts as a match) is the same whichever search answered.

/** Together at most the 32,000 characters (about 8,000 tokens) a small free model still accepts. */
const CORE_LENGTH = 20_000;
const MATCHES_LENGTH = 12_000;
export const KNOWLEDGE_LENGTH = CORE_LENGTH + MATCHES_LENGTH;
/** Read from the table; MATCHES_LENGTH decides how many are sent. */
const MAX_MATCHES = 50;

// Every part names its kind ("Work: ...", "Experience: ..."), but visitors use
// other words for it. Without these, "What have you built?" would find nothing.
const KIND_WORDS: ReadonlyArray<{ asked: RegExp; label: string; kind: KnowledgeKind }> = [
  { asked: /\b(built|projects?|portfolio)\b/i, label: "work", kind: "work" },
  { asked: /\b(worked|jobs?|career|employers?|employment)\b/i, label: "experience", kind: "experience" },
  { asked: /\b(write|writes|writing|wrote|blog|articles?)\b/i, label: "post", kind: "post" },
  { asked: /\b(technolog(y|ies)|tech|stack)\b/i, label: "skill", kind: "skill" },
  { asked: /\b(reviews?|testimonials?)\b/i, label: "feedback", kind: "feedback" },
];

export interface SearchResult {
  /** Best first. May hold core parts. */
  matches: KnowledgePartRow[];
  /** Whether the question itself, not only an earlier turn, matched. null: it has no word to look for ("What can you do?"). */
  matched: boolean | null;
  search: "text" | "voyage";
  /** Why Voyage was skipped, for the team. */
  searchNote: string | null;
}

export type FoundPart = KnowledgePartRow & { /** The search found it; a core part can be sent without that. */ matched: boolean };

export interface FoundParts extends Omit<SearchResult, "matches"> {
  /** Exactly the parts to send, core first, then best match first. */
  parts: FoundPart[];
}

/** Postgres text search, in one indexed query. */
export async function textSearch(question: string, turns: readonly ChatTurn[], reader: Pick<KnowledgeReader, "search">): Promise<Omit<SearchResult, "matches"> & { matches: KnowledgeMatch[] }> {
  const about = KIND_WORDS.filter(({ asked }) => asked.test(question));
  const asked = [question, ...about.map(({ label }) => label)].join(" ");
  const found = await reader.search(searchText(asked, turns), MAX_MATCHES);
  // Parts of a kind that was asked for go first, then other parts about the question. Parts that
  // only match an earlier turn come last: after a change of subject they are the wrong ones.
  const own = found.filter((part) => matchesQuestion(asked, part));
  const ofKind = own.filter((part) => about.some(({ kind }) => kind === part.kind));
  const matches = [...new Set([...ofKind, ...own, ...found])];
  return { matches, matched: questionWords(asked).length === 0 ? null : own.length > 0, search: "text", searchNote: null };
}

/** The text search's result with Voyage's in front, or with the reason why Voyage was skipped. */
function withVoyage(question: string, text: Awaited<ReturnType<typeof textSearch>>, voyage: VoyageAnswer): SearchResult {
  if (!voyage.ok) return { ...text, searchNote: voyage.note };
  // Voyage cannot see a part without a current vector, so those about the question take turns with
  // Voyage's own: behind them all, they could miss the size limit.
  const unseen = text.matches.filter((part) => part.vectorModel !== VOYAGE_MODEL && matchesQuestion(question, part));
  const first = Array.from({ length: Math.max(voyage.own.length, unseen.length) }, (_, index) => [voyage.own[index], unseen[index]]).flat();
  const byId = new Map([...first, ...voyage.around, ...text.matches].flatMap((part) => (part ? [[part.id, part] as const] : [])));
  return {
    matches: [...byId.values()],
    // Without a word to look for ("Thanks!") closeness says nothing about the question either.
    matched: text.matched === null ? null : text.matched || voyage.own.length > 0,
    search: "voyage",
    searchNote: null,
  };
}

/** `turns` is the conversation so far, oldest first, without the question. */
export async function findParts(question: string, turns: readonly ChatTurn[], reader: Pick<KnowledgeReader, "core" | "search"> = knowledgeReader, voyage: typeof voyageSearch = voyageSearch): Promise<FoundParts> {
  // Text search always runs: it costs one query, its answer is ready when Voyage fails, and only it finds parts that are not prepared.
  const [core, text, meaning] = await Promise.all([reader.core(), textSearch(question, turns, reader), voyage(question, turns, MAX_MATCHES)]);
  const { matches, ...result } = withVoyage(question, text, meaning);
  const found = new Set(matches.map((part) => part.id));
  const inCore = new Set(core.map((part) => part.id));
  const parts = [...fitParts(core, CORE_LENGTH), ...fitParts(matches.filter((part) => !inCore.has(part.id)), MATCHES_LENGTH)];
  return { ...result, parts: parts.map((part) => ({ ...part, matched: found.has(part.id) })) };
}

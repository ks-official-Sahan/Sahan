import "server-only";

import { fitParts, matchesQuestion, questionWords, searchText } from "@sahan-sac/chat-kit/retrieve";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import type { KnowledgePartRow, KnowledgeReader } from "@/lib/data/knowledge";
import { knowledgeReader } from "@/lib/data/knowledge-reader";

// Chooses what the chatbot is told for one question: the core parts, always, and
// the parts the search found. Everything after the search (order, size, what
// counts as a match) is the same whichever search answered.

/** Together at most the 32,000 characters (about 8,000 tokens) a small free model still accepts. */
const CORE_LENGTH = 24_000;
const MATCHES_LENGTH = 8_000;
export const KNOWLEDGE_LENGTH = CORE_LENGTH + MATCHES_LENGTH;
const MAX_MATCHES = 16;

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
export async function textSearch(question: string, turns: readonly ChatTurn[], reader: Pick<KnowledgeReader, "search">): Promise<SearchResult> {
  const found = await reader.search(searchText(question, turns), MAX_MATCHES);
  const own = found.filter((part) => matchesQuestion(question, part));
  // After a change of subject the earlier turns still match, so parts about the question itself go first.
  const matches = [...own, ...found.filter((part) => !own.includes(part))];
  return { matches, matched: questionWords(question).length === 0 ? null : own.length > 0, search: "text", searchNote: null };
}

/** `turns` is the conversation so far, oldest first, without the question. */
export async function findParts(question: string, turns: readonly ChatTurn[], reader: Pick<KnowledgeReader, "core" | "search"> = knowledgeReader): Promise<FoundParts> {
  // #172 puts Voyage in front of textSearch here.
  const [core, { matches, ...result }] = await Promise.all([reader.core(), textSearch(question, turns, reader)]);
  const found = new Set(matches.map((part) => part.id));
  const inCore = new Set(core.map((part) => part.id));
  const parts = [...fitParts(core, CORE_LENGTH), ...fitParts(matches.filter((part) => !inCore.has(part.id)), MATCHES_LENGTH)];
  return { ...result, parts: parts.map((part) => ({ ...part, matched: found.has(part.id) })) };
}

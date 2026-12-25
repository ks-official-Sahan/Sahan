import { queryTerms } from "@sahan-sac/chat-kit/knowledge";

import type { KnowledgeMatch, KnowledgePartRow } from "./knowledge";

// The text search over a saved copy of the Knowledge, for when Postgres is not
// asked (./knowledge-reader.ts). Like the database's: any word may match, by
// its stem, and rare words and words in the title count more. Pure.

/** "services" and "service", "hiring" and "hire" share a stem. Close to Postgres' English rule, not equal to it. */
function stem(word: string): string {
  const short = word.replace(/(?:ies|ing|ed|es|e|s|y)$/, "");
  return short.length >= 3 ? short : word;
}

const TITLE_WEIGHT = 3;

/** The parts that match any word of `text`, best first. */
export function searchParts(parts: readonly KnowledgePartRow[], text: string, limit: number): KnowledgeMatch[] {
  const asked = [...new Set(queryTerms(text).slice(0, 40).map(stem))];
  if (asked.length === 0) return [];
  const counted = parts.map((part) => {
    const title = new Set(queryTerms(part.title).map(stem));
    const body = new Set(queryTerms(part.text).map(stem));
    return { part, weights: asked.map((word): number => (title.has(word) ? TITLE_WEIGHT : body.has(word) ? 1 : 0)) };
  });
  // A word that is in every part says little about any of them.
  const rarity = asked.map((_, index) => Math.log(1 + parts.length / (1 + counted.filter(({ weights }) => weights[index] > 0).length)));
  return counted
    .map(({ part, weights }) => ({ ...part, vectorModel: null, rank: weights.reduce((sum, weight, index) => sum + weight * rarity[index], 0) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id))
    .slice(0, limit);
}

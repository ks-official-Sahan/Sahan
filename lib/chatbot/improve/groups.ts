import { queryTerms } from "@sahan-sac/chat-kit/knowledge";

import { REMOVED } from "./redact";

// Groups similar questions by the words they share. Pure and local: no question
// leaves the server for this. A group's key is its words, so the same question
// finds its group again in a later week.

/** A redacted question and the reply it got. */
export interface AskedQuestion {
  replyId: string;
  /** Who asked, only to count each person once. */
  person: string;
  question: string;
}

export interface QuestionGroup {
  key: string;
  question: string;
  asked: AskedQuestion[];
}

const SIMILAR = 0.6;
const MAX_TERMS = 12;

/** Null when the question has no word to group by. */
export function groupKeyOf(question: string): string | null {
  const terms = queryTerms(question.replaceAll(REMOVED, " ")).map((term) => (term.length > 3 && /[^s]s$/.test(term) ? term.slice(0, -1) : term).slice(0, 40));
  return [...new Set(terms)].slice(0, MAX_TERMS).sort().join(" ") || null;
}

function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0;
  for (const term of a) if (b.has(term)) shared += 1;
  return shared / (a.size + b.size - shared);
}

export const peopleIn = (asked: readonly AskedQuestion[]) => new Set(asked.map(({ person }) => person)).size;

/**
 * Puts each question in the most similar group: one of `knownKeys` (groups that
 * already have a draft) or a new one. Most asked first; ties keep the input order.
 */
export function groupQuestions(asked: readonly AskedQuestion[], knownKeys: readonly string[]): QuestionGroup[] {
  const candidates = knownKeys.map((key) => ({ key, terms: new Set(key.split(" ")) }));
  const groups = new Map<string, QuestionGroup>();
  for (const item of asked) {
    const key = groupKeyOf(item.question);
    if (!key) continue;
    const terms = new Set(key.split(" "));
    let best = { key, score: 0 };
    for (const candidate of candidates) {
      const score = similarity(terms, candidate.terms);
      if (score >= SIMILAR && score > best.score) best = { key: candidate.key, score };
    }
    if (best.score === 0) candidates.push({ key, terms });
    const group = groups.get(best.key);
    if (group) group.asked.push(item);
    else groups.set(best.key, { key: best.key, question: item.question, asked: [item] });
  }
  return [...groups.values()].sort((a, b) => peopleIn(b.asked) - peopleIn(a.asked));
}

/** Whether "many more people" asked since a person dismissed the group. */
export const mayReturn = (askCount: number, dismissedCount: number | null) => askCount >= Math.max((dismissedCount ?? 0) * 3, (dismissedCount ?? 0) + 10);

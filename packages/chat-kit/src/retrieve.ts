import { REFUSED_REPLY } from "./guard";
import { queryTerms } from "./knowledge";
import { partsText } from "./parts";
import type { ChatSource, ChatTurn } from "./types";

// Around the search for Knowledge parts: what is searched for, which parts fit,
// which of them a reply used, and whether the question was answered. Pure; the
// host app runs the search and stores the result. All of it is decided from the
// texts, never by asking the AI.

/** A Knowledge part that was sent with a question. */
export interface SentPart {
  title: string;
  text: string;
  /** Public address, from the Knowledge: a site path or an https link. */
  url: string | null;
  /** The search found it. A part that is sent with every question can be here without that. */
  matched: boolean;
}

const SEARCH_LENGTH = 1500;
const SEARCH_TURNS = 4;
const SEARCH_TURN_LENGTH = 300;

/**
 * What to search for: the question, then the start of the last turns, newest
 * first, so that "tell me more about that one" finds what was talked about. The
 * question comes first because a search may read only the first words.
 */
export function searchText(question: string, turns: readonly ChatTurn[]): string {
  const recent = turns.slice(-SEARCH_TURNS).reverse().map((turn) => turn.content.slice(0, SEARCH_TURN_LENGTH));
  return [question, ...recent].join("\n").slice(0, SEARCH_LENGTH);
}

// Postgres' own English stop words that queryTerms keeps: they match nothing in
// the search, so they must not count as a match here either.
const NOT_SEARCHED = new Set(
  "about above after again against all am any because been before being below between both but could did does doing don down during each few further had has having he her here hers herself him himself his if into its itself just more most myself no nor not now off once only other our ours ourselves out over own same she should so some such than their theirs them themselves then there these they those through too under until up very was we were when while who whom why will would yours yourself yourselves".split(" "),
);
// A greeting or a thank-you asks nothing, so it cannot be an unanswered question.
const SMALL_TALK = new Set("hello hey hi ok okay thank thanks bye goodbye morning evening afternoon good great please".split(" "));

/** The words of a question that a search can look for. */
export const questionWords = (question: string): string[] => queryTerms(question).filter((word) => !NOT_SEARCHED.has(word) && !SMALL_TALK.has(word));

/** "services" and "service", "hiring" and "hire" share a stem. Close to the search's own rule, not equal to it. */
const stem = (word: string): string => {
  const short = word.replace(/(?:ies|ing|ed|es|e|s|y)$/, "");
  return short.length >= 3 ? short : word;
};

/** Whether the part has a word of the question itself, not only of an earlier turn. */
export function matchesQuestion(question: string, part: Pick<SentPart, "title" | "text">): boolean {
  const words = queryTerms(`${part.title} ${part.text}`);
  return questionWords(question).map(stem).some((start) => words.some((word) => word.startsWith(start)));
}

/** The parts that fit in `maxLength` characters of partsText, in order. One that does not fit is skipped. */
export function fitParts<T extends Pick<SentPart, "title" | "text" | "url">>(parts: readonly T[], maxLength: number): T[] {
  let left = maxLength;
  return parts.filter((part) => {
    const { length } = partsText([part], { maxLength: Infinity });
    if (length > left) return false;
    left -= length;
    return true;
  });
}

const SHARED_WORDS = 4;
const MAX_SOURCES = 3;

const plain = (text: string): string => ` ${(text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? []).join(" ")} `;
const longWords = (text: string): Set<string> => new Set(queryTerms(text).filter((word) => word.length >= 5));

function linksTo(reply: string, url: string): boolean {
  if (url === "/") return false;
  const address = url.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${address}/?(?![\\w/-])`, "i").test(reply);
}

/**
 * The sent parts a reply used. A part counts when the reply
 * 1. links to its address, or
 * 2. names its title, or
 * 3. repeats at least 4 longer words that no other sent part and not the question has.
 * Rules 2 and 3 need the search to have found the part: the owner's name is in
 * almost every reply and would otherwise make the owner's part a source each time.
 */
export function usedParts<T extends SentPart>(parts: readonly T[], reply: string, question: string): T[] {
  const said = plain(reply);
  const asked = new Set(queryTerms(question));
  const replyWords = [...longWords(reply)].filter((word) => !asked.has(word));
  const words = parts.map((part) => longWords(`${part.title} ${part.text}`));
  const holders = new Map<string, number>();
  for (const set of words) for (const word of set) holders.set(word, (holders.get(word) ?? 0) + 1);

  return parts.filter((part, index) => {
    if (part.url && linksTo(reply, part.url)) return true;
    if (!part.matched) return false;
    const title = plain(part.title);
    if (title.trim().length >= 3 && said.includes(title)) return true;
    return replyWords.filter((word) => words[index].has(word) && holders.get(word) === 1).length >= SHARED_WORDS;
  });
}

/** Only a path on the site or an https address becomes a link. */
const isPublicAddress = (url: string): boolean => /^\/(?![/\\])/.test(url) || url.startsWith("https://");

export interface ReplyFacts {
  /** Title and address as the Knowledge has them, at most 3, what the search found first. */
  sources: ChatSource[];
  /** false: nothing in the Knowledge matched. null: the question had nothing to search for, so nobody can say. */
  answered: boolean | null;
}

/**
 * The links under a reply, and whether its question was answered: yes when the
 * reply used a part the search found, otherwise whether the question matched any
 * part. The first half is for a follow-up ("and that one?"), which matches only
 * through the earlier turns. A link to a part that is always sent, such as the
 * contact page under "I don't have that information", does not make an answer.
 * `reply` is the filtered text the visitor sees.
 */
export function replyFacts(found: { parts: readonly SentPart[]; matched: boolean | null }, reply: string, question: string): ReplyFacts {
  const used = reply === REFUSED_REPLY ? [] : usedParts(found.parts, reply, question);
  const sources = new Map<string, ChatSource>();
  for (const { title, url } of [...used.filter((part) => part.matched), ...used.filter((part) => !part.matched)]) {
    if (url && isPublicAddress(url) && !sources.has(url)) sources.set(url, { title, url });
  }
  return { sources: [...sources.values()].slice(0, MAX_SOURCES), answered: used.some((part) => part.matched) || found.matched };
}

import { looksLikeLeak } from "@sahan-sac/ai-core/guard";

import { privateDetailIn } from "../private-details";
import { chatSite } from "../site";

// Removes personal details from visitors' words before any AI or search service
// sees them. Pure. It removes too much rather than too little, and a text that
// still looks private afterwards, or holds a secret, is dropped (null).

export const REMOVED = "[removed]";

const PATTERNS: readonly RegExp[] = [
  /[^\s@<>()[\]]+@[^\s@<>()[\]]+/g, // email
  /\b(?:https?:\/\/|www\.)\S+/gi,
  /\b(?!(?:asp\.net|socket\.io)\b)(?:[\p{L}\p{N}-]+\.)+(?:com|net|org|io|lk|co|dev|app|ai|me|info|biz|uk|us|in|au|de)\b(?:\/\S*)?/giu,
  /(?<![\p{L}\p{N}])@[\p{L}\p{N}_.-]{2,}/gu, // handle
  /\b\d{1,5}[A-Za-z]?(?:\/\d+)?,?\s+(?:\p{Lu}[\p{L}'’]+\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Mawatha)\b/gu,
  /\+?\(?\d(?:[\s().\-/]{0,2}\d){6,}[vVxX]?/g, // phone, card or id number
];

// Words that introduce a name. After the first three any word is a name; after the rest only a capitalised one is.
const NAMES: readonly RegExp[] = [
  /\b([Mm]y name is|[Mm]y name['’]s|[Cc]all me)\s+[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]*)*/gu,
  /\b([Ii] am|[Ii]['’]?m|[Tt]his is|[Ww]e are|[Ww]e['’]re|[Ii] work (?:at|for)|[Ww]e work (?:at|for)|[Oo]ur company(?: is)?|[Mm]y company(?: is)?|[Rr]egards,?|[Tt]hanks,)\s+\p{Lu}[\p{L}\p{N}'’&.-]*(?:\s+\p{Lu}[\p{L}\p{N}'’&.-]*)*/gu,
];

// A name typed in lower case, told from ordinary words by the phrase before it and by what follows.
const NOT_A_NAME =
  "\\p{L}{3,}ing|using|interested|based|located|confused|impressed|excited|supposed|concerned|worried|tired|also|always|currently|just|not|now|quite|really|so|still|very|" +
  "a|an|the|my|our|your|his|her|their|this|that|one|some|all|both|in|on|at|from|of|for|with|to|here|there|new|good|great|nice|cool|fine|ok|okay|sorry|sure|happy|glad|curious|ready|able|unable|aware|lost|stuck|done|back|home|perfect|awesome|amazing";
const PERSON = `(?!(?:${NOT_A_NAME})(?![\\p{L}\\p{N}]))[\\p{L}][\\p{L}'’-]*(?:\\.(?=\\s))?`;
const PLACE = "(?!(?:a|an|the|my|our|your|this|that|home|here|it)(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}](?:[\\p{L}\\p{N}&'’.-]*[\\p{L}\\p{N}])?";
// The words up to the next stop are the company's name; without one, only the next word is.
const COMPANY = `(?:${PLACE}(?:\\s+[\\p{L}\\p{N}&'’-]+){0,2}(?=\\s*(?:[,.;!?]|$))|${PLACE})`;
const LOWER_CASE_NAMES: readonly RegExp[] = [
  new RegExp(`(?<![\\p{L}\\p{N}])(i am|i['’]?m|this is|we are|we['’]re)\\s+${PERSON}(?:\\s+${PERSON}){0,2}?(?:(\\s+(?:from|at))\\s+${COMPANY}|(?=\\s+(?:from|at|here)(?![\\p{L}\\p{N}])))`, "giu"),
  new RegExp(`(?<![\\p{L}\\p{N}])(i am|i['’]?m)\\s+${PERSON}(?:\\s+${PERSON}){0,2}?()(?=\\s*[,.;!]|\\s*$|\\s+and\\s+(?:i|we|my|our)(?![\\p{L}\\p{N}]))`, "giu"),
  new RegExp(`(?<![\\p{L}\\p{N}])((?:i|we) work (?:at|for))\\s+${COMPANY}()`, "giu"),
  new RegExp(`(?<![\\p{L}\\p{N}])(regards|thanks|cheers),?\\s+${PERSON}(?:\\s+${PERSON})?()(?=[\\s.!]*$)`, "giu"),
];

function removePatterns(text: string): string {
  let out = text.normalize("NFKC").replace(/[\u200B\u2060\uFEFF]/g, "");
  for (const pattern of PATTERNS) out = out.replace(pattern, REMOVED);
  for (const pattern of LOWER_CASE_NAMES) out = out.replace(pattern, (_, intro: string, link?: string) => `${intro} ${REMOVED}${link ? `${link} ${REMOVED}` : ""}`);
  for (const pattern of NAMES) out = out.replace(pattern, `$1 ${REMOVED}`);
  return out;
}

function finish(text: string, maxLength: number): string | null {
  const clean = text
    .replace(/\s+/g, " ")
    .replace(/\[removed\](?:[\s,.&-]*\[removed\])+/g, REMOVED)
    .trim()
    .slice(0, maxLength);
  return privateDetailIn(clean) === null ? clean : null;
}

const WORD = /[\p{L}\p{N}]+(?:['’.&+#-]+[\p{L}\p{N}]+)*[+#]*/gu;
export const wordsOf = (text: string): string[] => text.normalize("NFKC").toLowerCase().match(WORD) ?? [];

// Capitalised only because they start a sentence, so they are not names.
const COMMON = new Set(
  ("cv compare describe did didn't don't explain give list many more much should show tell " +
    "a about after all also an and any are as at be because before but by can could currently do does for from had has have hello hey hi how i i'd i'll i'm i've if in is it it's its " +
    "just let looking may me my need no not of on one or our please so some thank thanks that the their there these they this to us want was we we'd we'll we're we've were what when where which who why will with would yes you your").split(" ")
);

const bare = (word: string) => word.toLowerCase().replaceAll("’", "'").replace(/'s$/, "");
const allowed = (word: string, known: ReadonlySet<string>) =>
  !/\p{Lu}/u.test(word) || COMMON.has(word.toLowerCase().replaceAll("’", "'")) || COMMON.has(bare(word)) || known.has(word.toLowerCase()) || known.has(bare(word));

/** `text` with REMOVED for every word that `keep` refuses. */
const removeWords = (text: string, keep: (word: string) => boolean) =>
  text.split(REMOVED).map((piece) => piece.replace(WORD, (word) => (keep(word) ? word : REMOVED))).join(REMOVED);

/** Kinds whose words are technologies and offers, never client names. */
const VOCABULARY = new Set(["skill", "service", "package"]);
const OWNER_WORDS = wordsOf([chatSite.authorFullName, chatSite.author, chatSite.role, chatSite.company, chatSite.location].join(" "));

/** Capitalised words that name nobody private: public skills and offers, and the owner. */
export const publicWords = (parts: readonly { kind: string; title: string; text: string }[]): ReadonlySet<string> =>
  new Set([...OWNER_WORDS, ...parts.filter(({ kind }) => VOCABULARY.has(kind)).flatMap(({ title, text }) => wordsOf(`${title} ${text}`))]);

/**
 * A visitor's chat question without personal details, or null when it cannot be used. With `known`, every other
 * capitalised word goes too, as in redactLead.
 * shortcut: search by meaning passes no `known`, so another person's capitalised name can stay in what it sends;
 * give it one when reading the vocabulary for each question is cheap enough.
 */
export function redactQuestion(text: string, known?: ReadonlySet<string>): string | null {
  if (looksLikeLeak(text)) return null;
  const clean = removePatterns(text);
  return finish(known ? removeWords(clean, (word) => allowed(word, known)) : clean, 500);
}

export interface LeadText {
  name: string;
  email: string;
  topic: string | null;
  message: string;
}

/**
 * A lead's topic and message without names, contact or company details, or null
 * when it cannot be used. Every capitalised word goes, unless it is a common
 * word or in `known`, the words of public skills and services.
 * shortcut: another person's or company's name typed in lower case stays; use a
 * name recogniser that runs on this server if that turns out to happen.
 */
export function redactLead(lead: LeadText, known: ReadonlySet<string>): string | null {
  const source = [lead.topic, lead.message].filter(Boolean).join("\n");
  if (looksLikeLeak(source)) return null;
  const [local = "", domain = ""] = lead.email.toLowerCase().split("@");
  const own = new Set([...wordsOf(lead.name), ...`${local}.${domain}`.split(/[^\p{L}\p{N}]+/u)].flatMap((word) => [word, ...word.split(/[^\p{L}\p{N}]+/u)]).filter((word) => word.length > 1));
  // "acmestudio.lk" also names "Acme Studio".
  const isOwn = (word: string) => own.has(word) || word.split(/[^\p{L}\p{N}]+/u).some((piece) => own.has(piece) || (piece.length >= 4 && `${local} ${domain}`.includes(piece)));

  const text = removeWords(removePatterns(source), (word) => !isOwn(word.toLowerCase()) && allowed(word, known));
  const clean = finish(text, 3000);
  // Nothing worth asking about is left.
  return clean && wordsOf(clean.replaceAll(REMOVED, " ")).length >= 4 ? clean : null;
}

import { looksLikeLeak } from "@sahan-sac/ai-core/guard";

import { privateDetailIn } from "../private-details";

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

function removePatterns(text: string): string {
  let out = text.normalize("NFKC").replace(/[\u200B\u2060\uFEFF]/g, "");
  for (const pattern of PATTERNS) out = out.replace(pattern, REMOVED);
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

/** A visitor's chat question without personal details, or null when it cannot be used. */
export function redactQuestion(text: string): string | null {
  return looksLikeLeak(text) ? null : finish(removePatterns(text), 500);
}

const WORD = /[\p{L}\p{N}]+(?:['’.&+#-]+[\p{L}\p{N}]+)*[+#]*/gu;
export const wordsOf = (text: string): string[] => text.normalize("NFKC").toLowerCase().match(WORD) ?? [];

// Capitalised only because they start a sentence, so they are not names.
const COMMON = new Set(
  ("a about after all also an and any are as at be because before but by can could currently do does for from had has have hello hey hi how i i'd i'll i'm i've if in is it it's its " +
    "just let looking may me my need no not of on one or our please so some thank thanks that the their there these they this to us want was we we'd we'll we're we've were what when where which who why will with would yes you your").split(" ")
);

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

  const text = removePatterns(source)
    .split(REMOVED)
    .map((piece) =>
      piece.replace(WORD, (word) => {
        const lower = word.toLowerCase();
        if (isOwn(lower)) return REMOVED;
        const plain = lower.replaceAll("’", "'");
        return /\p{Lu}/u.test(word) && !COMMON.has(plain) && !known.has(lower) ? REMOVED : word;
      })
    )
    .join(REMOVED);
  const clean = finish(text, 3000);
  // Nothing worth asking about is left.
  return clean && wordsOf(clean.replaceAll(REMOVED, " ")).length >= 4 ? clean : null;
}

// Where a reply that is still being written can be cut: after a finished sentence, and never where the
// text that follows could change what the filter or the Markdown makes of the text before it.

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** Ends in a full stop that need not end a sentence: "Dr.", "e.g.", an initial, a list number. A wrong guess only waits for the next sentence. */
const ABBREVIATION = /(?:^|[\s(["'“*_])(?:\p{L}|Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|e\.g|i\.e|cf|approx|no|vol|fig|Inc|Ltd|Co|Corp|\d+)\.[^\S\n]*$/iu;

/** Thai and Lao mark no sentence end, so their text is cut at a space once this much is waiting. */
const UNPUNCTUATED = /[\u0E00-\u0EFF]/;
const UNPUNCTUATED_LENGTH = 160;

/** The end of the last finished sentence in `text` after `from`, or `from` when none is finished yet. */
export function finishedUntil(text: string, from: number): number {
  const tail = text.slice(from);
  const segments = [...segmenter.segment(tail)];
  // The last segment may still grow.
  for (let i = segments.length - 2; i >= 0; i--) {
    const end = from + segments[i].index + segments[i].segment.length;
    if (endsSentence(text.slice(from, end)) && !isOpen(text.slice(0, end))) return end;
  }
  if (tail.length >= UNPUNCTUATED_LENGTH && UNPUNCTUATED.test(tail)) {
    const end = from + tail.search(/\s\S*$/) + 1;
    if (end > from && !isOpen(text.slice(0, end))) return end;
  }
  return from;
}

function endsSentence(text: string): boolean {
  if (ABBREVIATION.test(text)) return false;
  if (/\s$/.test(text)) return true;
  // No space after it: a real end in Chinese or Japanese, but inside an address or a key in ASCII ("/?q=").
  const word = /\S*$/.exec(text)![0];
  return /[^\x00-\x7F]$/.test(word) && !/:\/\/|www\.|mailto:/i.test(word);
}

/** Inside a tag, a private key, code, bold text or a link's label. */
function isOpen(text: string): boolean {
  if (text.lastIndexOf("<") > text.lastIndexOf(">")) return true;
  const upper = text.toUpperCase();
  if (upper.lastIndexOf("-----BEGIN") > upper.lastIndexOf("-----END")) return true;
  if (isOdd(text, "```")) return true;
  const line = text.slice(text.lastIndexOf("\n") + 1);
  return isOdd(line, "`") || isOdd(line, "**") || line.lastIndexOf("[") > line.lastIndexOf("]");
}

const isOdd = (text: string, mark: string) => text.split(mark).length % 2 === 0;

const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * First and last initial of a name, "?" when there is none. Whole graphemes: half
 * an emoji renders as a broken character and does not match between server and browser.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 2 && SUFFIX.test(words[words.length - 1])) words.pop();
  const ends = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return ends.map((word) => [...graphemes.segment(word)][0].segment.toUpperCase()).join("") || "?";
}

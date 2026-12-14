/**
 * Fuzzy match and ranking for the command palette. Pure, so it is unit-tested
 * without a browser and shared by every palette instance.
 *
 * Matching folds case and accents ("resume" finds "Résumé") one character at a
 * time, so the returned indices still point into the original label and the UI
 * can highlight exactly the letters people typed.
 */
export interface Match {
  score: number;
  /** Code-point indices of the label that matched (empty for keyword-only hits). */
  indices: number[];
}

export interface Rankable {
  id: string;
  label: string;
  /** Extra words that should find the item (never shown). */
  keywords?: string;
}

export interface RankableGroup<T extends Rankable> {
  heading: string;
  items: T[];
  /** Hidden until something is typed: big lists (posts, projects) would bury the few that matter. */
  searchOnly?: boolean;
}

export interface RankedGroup<T extends Rankable> {
  heading: string;
  /** `index` is the running position across all groups, for arrow keys and aria-activedescendant. */
  items: { item: T; indices: number[]; index: number }[];
}

const MARKS = /\p{M}+/gu;
// One folded string per code point, so positions survive the fold.
const fold = (text: string) => Array.from(text, (ch) => (ch.normalize("NFD").replace(MARKS, "") || ch).toLowerCase());
const isSeparator = (ch: string | undefined) => ch === undefined || /[\s/\-_.:,()]/.test(ch);

function indexOf(haystack: string[], needle: string[]): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let k = 0; k < needle.length; k++) if (haystack[i + k] !== needle[k]) continue outer;
    return i;
  }
  return -1;
}

/**
 * A substring beats a scattered match; a match at a word start beats one
 * mid-word; fewer gaps beat more. Returns null when not every letter is found
 * in order.
 */
export function matchCommand(query: string, text: string): Match | null {
  const q = fold(query.trim());
  if (!q.length) return { score: 0, indices: [] };
  const t = fold(text);

  const at = indexOf(t, q);
  if (at !== -1) {
    const indices = Array.from({ length: q.length }, (_, k) => at + k);
    return { score: 100 - at + (isSeparator(t[at - 1]) ? 50 : 0), indices };
  }

  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of q) {
    if (/\s/.test(ch)) continue;
    const i = t.indexOf(ch, from);
    if (i === -1) return null;
    score += isSeparator(t[i - 1]) ? 8 : 0;
    score -= indices.length ? i - indices[indices.length - 1] - 1 : i;
    indices.push(i);
    from = i + 1;
  }
  return { score, indices };
}

/**
 * Whole query against the label first; then every word on its own against the
 * label or the keywords, in any order ("post new" finds "New post"); keyword
 * hits rank below label hits.
 */
export function scoreCommand(query: string, item: Rankable): Match | null {
  const whole = matchCommand(query, item.label);
  if (whole) return whole;

  const words = query.trim().split(/\s+/).filter(Boolean);
  let score = 0;
  const indices = new Set<number>();
  for (const word of words) {
    const onLabel = matchCommand(word, item.label);
    const onKeywords = onLabel ? null : item.keywords ? matchCommand(word, item.keywords) : null;
    if (onLabel) {
      score += onLabel.score;
      onLabel.indices.forEach((i) => indices.add(i));
    } else if (onKeywords) score += onKeywords.score - 40;
    else return null;
  }
  return { score: score - 20, indices: [...indices].sort((a, b) => a - b) };
}

/**
 * Filters and ranks inside each group. Groups keep their order and empty ones
 * drop; `perGroup` caps long groups so the list stays scannable.
 */
export function rankCommands<T extends Rankable>(groups: readonly RankableGroup<T>[], query: string, perGroup = Infinity): RankedGroup<T>[] {
  const typed = query.trim().length > 0;
  let index = 0;
  const out: RankedGroup<T>[] = [];
  for (const group of groups) {
    if (group.searchOnly && !typed) continue;
    const rows: { item: T; match: Match }[] = [];
    for (const item of group.items) {
      const match = scoreCommand(query, item);
      if (match) rows.push({ item, match });
    }
    if (!rows.length) continue;
    // Stable sort: equal scores keep the order the group was given in.
    rows.sort((a, b) => b.match.score - a.match.score);
    out.push({
      heading: group.heading,
      items: rows.slice(0, perGroup).map(({ item, match }) => ({ item, indices: match.indices, index: index++ })),
    });
  }
  return out;
}

/** Recent ids that still name a command the current user can run, newest first, without repeats. */
export function pickRecent<T extends Rankable>(ids: unknown, items: readonly T[], max = 5): T[] {
  if (!Array.isArray(ids)) return [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const out: T[] = [];
  for (const id of new Set(ids)) {
    const item = typeof id === "string" ? byId.get(id) : undefined;
    if (item) out.push(item);
    if (out.length === max) break;
  }
  return out;
}

/** Puts `id` first in the recent list and trims it. */
export function pushRecent(ids: unknown, id: string, max = 5): string[] {
  const previous = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && x !== id) : [];
  return [id, ...previous].slice(0, max);
}

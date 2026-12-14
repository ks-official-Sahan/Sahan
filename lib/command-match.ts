/**
 * Fuzzy match for the command palette. Returns the indices of `text` that
 * matched (so the UI can highlight them) and a score, or null for no match.
 * A substring beats a scattered match; a match at a word start beats one
 * mid-word; fewer gaps beat more.
 */
export interface Match {
  score: number;
  indices: number[];
}

const isWordStart = (text: string, i: number) => i === 0 || /[\s/\-_.]/.test(text[i - 1]);

export function matchCommand(query: string, text: string): Match | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, indices: [] };
  const t = text.toLowerCase();

  const at = t.indexOf(q);
  if (at !== -1) {
    const indices = Array.from({ length: q.length }, (_, k) => at + k);
    return { score: 100 - at + (isWordStart(t, at) ? 50 : 0), indices };
  }

  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const i = t.indexOf(ch, from);
    if (i === -1) return null;
    score += isWordStart(t, i) ? 8 : 0;
    score -= indices.length ? i - indices[indices.length - 1] - 1 : i;
    indices.push(i);
    from = i + 1;
  }
  return { score, indices };
}

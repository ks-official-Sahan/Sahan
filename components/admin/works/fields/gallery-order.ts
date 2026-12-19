// Swaps two neighbours. Returns a new array; the caller keeps keys and images in step.
export function swapItems<T>(items: readonly T[], a: number, b: number): T[] {
  const next = [...items];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

// After a move the moved image sits at `index`. Its button for `direction` is
// disabled at the end it just reached, so focus goes to the opposite one.
export function focusDirectionAfterMove(length: number, index: number, direction: "up" | "down"): "up" | "down" {
  if (direction === "down" && index === length - 1) return "up";
  if (direction === "up" && index === 0) return "down";
  return direction;
}

// Row to focus after removing one: the next row moves into its place; removing
// the last row focuses the new last one. Null when the list is now empty.
export function rowToFocusAfterRemove(newLength: number, removedIndex: number): number | null {
  if (newLength === 0) return null;
  return Math.min(removedIndex, newLength - 1);
}

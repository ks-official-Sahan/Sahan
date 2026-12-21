// The excerpt a list shows for a post without a hand-written one: the start
// of its plain text, computed once on save and stored as posts.autoExcerpt,
// so a list read never loads the whole text just to cut 200 characters.

export const EXCERPT_CHARS = 200;

export function autoExcerptOf(contentText: string): string {
  const text = contentText.replace(/\s+/g, " ").trim();
  if (text.length <= EXCERPT_CHARS) return text;
  const cut = text.slice(0, EXCERPT_CHARS - 1);
  const end = cut.lastIndexOf(" ");
  // A cut excerpt ends on a whole word and says it was cut; one long word is kept as is.
  return end > EXCERPT_CHARS / 2 ? `${cut.slice(0, end)}…` : text.slice(0, EXCERPT_CHARS);
}

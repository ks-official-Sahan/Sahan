import { stripTags, unescapeHtml } from "./chart";

// Sections of a post that is written in steps, inside the post's body. A
// section begins at its "##" heading and ends at the next one, so the writer
// can edit the body freely between two sections. Safe in the browser; the call
// that writes a section is ./sections-ai.

/** A section of the Outline, in order, with the heading its text has in the post body; null before it is written. */
export interface PlacedSection {
  id: string;
  writtenAs: string | null;
}

const TOP_HEADING = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
const EMPTY_BODY = /^(?:\s|<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)*$/i;

const plain = (html: string): string => unescapeHtml(stripTags(html).replace(/&nbsp;/g, " ")).replace(/\s+/g, " ").trim();

/** The first "##" heading of a section's HTML, as plain text. */
export function headingOf(html: string): string | null {
  const [first] = html.matchAll(TOP_HEADING);
  return first ? plain(first[1]!) : null;
}

/** The first section without a text: a failed one counts. */
export const firstUnfinished = <T extends { state: string }>(sections: readonly T[]): T | undefined => sections.find((section) => section.state !== "done");

interface Span {
  start: number;
  end: number;
}

/** Where each written section is in the body. Equal headings are matched in order. */
function spansOf(body: string, sections: readonly PlacedSection[]): Map<string, Span> {
  const matches = [...body.matchAll(TOP_HEADING)];
  const free = matches.map((match, i) => ({ heading: plain(match[1]!), start: match.index, end: matches[i + 1]?.index ?? body.length }));
  const spans = new Map<string, Span>();
  for (const { id, writtenAs } of sections) {
    if (writtenAs === null) continue;
    const at = free.findIndex(({ heading }) => heading === writtenAs);
    if (at === -1) continue;
    const [{ start, end }] = free.splice(at, 1) as [Span];
    spans.set(id, { start, end });
  }
  return spans;
}

/** A section's HTML in the body, or null when it is not there. */
export function sectionIn(body: string, sectionId: string, sections: readonly PlacedSection[]): string | null {
  const span = spansOf(body, sections).get(sectionId);
  return span ? body.slice(span.start, span.end) : null;
}

/**
 * What a reader sees of a section: equal when only the markup was written
 * another way, as the editor does on every save.
 */
export const sectionPrint = (html: string | null): string => (html === null ? "" : plain(html.replace(/<img\b[^>]*?\bsrc="([^"]*)"[^>]*>/gi, " [$1] ")));

/**
 * The body with a section's new text: in place of its old text, or after the
 * nearest earlier section that is in the body, or before the nearest later
 * one, or at the end. Everything else stays as it is.
 */
export function placeSection(body: string, { sectionId, html, sections }: { sectionId: string; html: string; sections: readonly PlacedSection[] }): string {
  const base = EMPTY_BODY.test(body) ? "" : body;
  const spans = spansOf(base, sections);
  const own = spans.get(sectionId);
  if (own) return base.slice(0, own.start) + html + base.slice(own.end);

  const index = sections.findIndex(({ id }) => id === sectionId);
  const earlier = index === -1 ? undefined : sections.slice(0, index).findLast(({ id }) => spans.has(id));
  const later = index === -1 ? undefined : sections.slice(index + 1).find(({ id }) => spans.has(id));
  const at = earlier ? spans.get(earlier.id)!.end : later ? spans.get(later.id)!.start : base.length;
  return base.slice(0, at) + html + base.slice(at);
}

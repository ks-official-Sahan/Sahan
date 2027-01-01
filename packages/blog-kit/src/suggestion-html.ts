// Finding and changing one passage or image in a post's HTML, for the editor's
// suggestions. Browser-safe and pure: the server uses the same functions to
// check that a suggestion can be applied before it offers it.

/** One tag, honouring quoted attribute values that contain ">". */
const TAG = /<(?:"[^"]*"|'[^']*'|[^'"<>])*>/g;
/** Text in these is left alone: a link cannot nest, and headings, code and figures are not prose. */
const SKIPPED = new Set(["a", "h1", "h2", "h3", "h4", "h5", "h6", "code", "pre", "figure", "details", "svg", "button"]);

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!);
const encodeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const encodeAttribute = (text: string) => encodeText(text).replace(/"/g, "&quot;");

/** Every run of text that may take a link, with its place in `html`. */
function linkableRuns(html: string): Array<{ start: number; text: string }> {
  const runs: Array<{ start: number; text: string }> = [];
  let depth = 0;
  let from = 0;
  const push = (to: number) => {
    if (depth === 0 && to > from) runs.push({ start: from, text: html.slice(from, to) });
  };
  for (const match of html.matchAll(TAG)) {
    push(match.index);
    const name = /^<\/?([a-z][a-z0-9]*)/i.exec(match[0])?.[1]?.toLowerCase();
    if (name && SKIPPED.has(name) && !match[0].endsWith("/>")) depth = Math.max(0, depth + (match[0][1] === "/" ? -1 : 1));
    from = match.index + match[0].length;
  }
  push(html.length);
  return runs;
}

/** The text a link can be put on, one run per line. */
export function linkableText(html: string): string {
  return linkableRuns(html).map((run) => decode(run.text).trim()).filter(Boolean).join("\n");
}

const WORD_BEFORE = /[\p{L}\p{N}]$/u;
const WORD_AFTER = /^[\p{L}\p{N}]/u;
const INSIDE_ENTITY = /&[#\w]*$/;

/** `html` with the first whole-word `phrase` linked to `href`, or null when the phrase is not there to link. */
export function linkPhrase(html: string, phrase: string, href: string): string | null {
  const wanted = encodeText(phrase.trim());
  if (!wanted) return null;
  for (const run of linkableRuns(html)) {
    for (let at = run.text.indexOf(wanted); at !== -1; at = run.text.indexOf(wanted, at + 1)) {
      const before = run.text.slice(0, at);
      const after = run.text.slice(at + wanted.length);
      if (WORD_BEFORE.test(before) || WORD_AFTER.test(after) || INSIDE_ENTITY.test(before)) continue;
      const start = run.start + at;
      return `${html.slice(0, start)}<a href="${encodeAttribute(href)}">${wanted}</a>${html.slice(start + wanted.length)}`;
    }
  }
  return null;
}

export interface BodyImage {
  /** Position among the body's images. */
  index: number;
  src: string;
  alt: string;
  mediaId: string | null;
}

const attribute = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? decode(match[1] ?? match[2] ?? "") : null;
};

const imageTags = (html: string) => [...html.matchAll(TAG)].filter((match) => /^<img[\s/>]/i.test(match[0]));

export function bodyImages(html: string): BodyImage[] {
  return imageTags(html).map((match, index) => ({
    index,
    src: attribute(match[0], "src") ?? "",
    alt: (attribute(match[0], "alt") ?? "").trim(),
    mediaId: attribute(match[0], "data-media-id"),
  }));
}

/**
 * `html` with one image's description changed, or null when that image moved or
 * its description is no longer the one the writer was shown (`image.alt`), so a
 * description written in the meantime is never overwritten.
 */
export function setImageAlt(html: string, image: BodyImage, alt: string): string | null {
  const current = bodyImages(html)[image.index];
  if (!current || current.src !== image.src || current.alt !== image.alt) return null;
  const match = imageTags(html)[image.index]!;
  const bare = match[0].replace(/\salt(?:\s*=\s*(?:"[^"]*"|'[^']*'))?(?=[\s/>])/i, "");
  const tag = bare.replace(/^<img/i, (name) => `${name} alt="${encodeAttribute(alt)}"`);
  return html.slice(0, match.index) + tag + html.slice(match.index + match[0].length);
}

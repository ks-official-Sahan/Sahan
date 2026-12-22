import { createHash } from "node:crypto";

import { defuse, looksLikeLeak } from "@sahan-sac/ai-core/guard";

// Turns the approved text of one original (a Work, a page, a Training entry)
// into the small parts the Knowledge stores. Pure: the host app chooses the
// fields and stores the result. Nothing leaves here without the secret filter.

/** The longest text of one part. */
export const PART_LENGTH = 1500;
const TITLE_LENGTH = 200;

export const BLOCKED_SECRET = "The text looks like it contains a password, key or token.";

/** One approved text of an original. Most kinds have one; a page has one per section. */
export interface PartSection {
  title: string;
  text: string;
  /** Public address: a site path ("/works/x") or an https link. */
  url?: string | null;
  /** Sent with every question. */
  core?: boolean;
}

export interface BuiltPart {
  /** Position within the original, from 0. */
  part: number;
  title: string;
  /** Empty when blockedReason is set. */
  text: string;
  url: string | null;
  core: boolean;
  /** SHA-256 of title and text: what a stored vector must have been made from. */
  hash: string;
  blockedReason: string | null;
}

export const partHash = (title: string, text: string): string => createHash("sha256").update(`${title}\n${text}`).digest("hex");

/** Cuts text at a paragraph, line or word end, whichever is last inside the limit. */
function split(text: string): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > PART_LENGTH) {
    const window = rest.slice(0, PART_LENGTH);
    // A cut in the first half would leave a tiny part, so the next kind of break is tried.
    const at = ["\n\n", "\n", " "].map((mark) => window.lastIndexOf(mark)).find((index) => index > PART_LENGTH / 2);
    // Never between the two halves of a surrogate pair.
    const end = at ?? (/[\uD800-\uDBFF]$/.test(window) ? PART_LENGTH - 1 : PART_LENGTH);
    pieces.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/**
 * The parts of one original, in order. A section that looks like it holds a
 * secret becomes one blocked part without its text. It is checked whole, before
 * it is cut, so a secret across two parts is still seen.
 */
export function buildParts(sections: readonly PartSection[]): BuiltPart[] {
  const parts: Omit<BuiltPart, "part">[] = [];
  for (const section of sections) {
    const text = defuse(section.text).trim();
    if (!text) continue;
    const title = defuse(section.title).replace(/\s+/g, " ").trim().slice(0, TITLE_LENGTH);
    const url = section.url?.trim() || null;
    const core = section.core ?? false;

    if (looksLikeLeak(`${section.title}\n${text}\n${url ?? ""}`)) {
      const shown = looksLikeLeak(section.title) ? "Hidden title" : title;
      parts.push({ title: shown, text: "", url: url && looksLikeLeak(url) ? null : url, core: false, hash: partHash(shown, ""), blockedReason: BLOCKED_SECRET });
      continue;
    }
    for (const piece of split(text)) parts.push({ title, text: piece, url, core, hash: partHash(title, piece), blockedReason: null });
  }
  return parts.map((part, index) => ({ part: index, ...part }));
}

/** Parts as reference text for the prompt, in the given order, within `maxLength`. A part that does not fit is left out. */
export function partsText(parts: readonly { title: string; text: string; url: string | null }[], options: { maxLength: number; maxPartLength?: number }): string {
  const maxPart = options.maxPartLength ?? PART_LENGTH;
  let out = "";
  for (const { title, text, url } of parts) {
    const body = text.length > maxPart ? `${text.slice(0, maxPart).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}...` : text;
    const block = `### ${title}\n${body}\n${url && !body.includes(url) ? `Page: ${url}\n` : ""}\n`;
    if (out.length + block.length <= options.maxLength) out += block;
  }
  return out;
}

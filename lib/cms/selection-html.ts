import "server-only";

import sanitizeHtml from "sanitize-html";

import { sanitizeRich } from "./rich-text";

// What an AI tool may return for a selected passage (#158): sanitized like any
// post body, then only the tags and addresses the selection already had.

const SAME_TAG: Record<string, string> = { b: "strong", i: "em" };
const TYPED_URL = /\b(?:https?:\/\/|www\.)[^\s<>"']*[^\s<>"'.,;:!?)]/gi;
const BLOCK_END = /<(?:\/(?:p|li|h[1-6]|blockquote|pre|div)|br\s*\/?)>/gi;

/** Both arguments may be raw HTML. The result holds no tag, link or typed address that `selection` lacks. */
export function keepSelectionMarkup(selection: string, reply: string): string {
  const original = sanitizeRich(selection);
  const tags = new Set<string>();
  const links = new Map<string, string | undefined>();
  sanitizeHtml(original, {
    allowedTags: false,
    allowedAttributes: false,
    transformTags: {
      "*": (tagName, attribs) => {
        tags.add(SAME_TAG[tagName] ?? tagName);
        if (tagName === "a") links.set(attribs.href, attribs.title);
        return { tagName, attribs };
      },
    },
  });
  const urls = new Set(original.match(TYPED_URL) ?? []);

  // A removed block or line break must not join two words.
  return sanitizeHtml(sanitizeRich(reply).replace(BLOCK_END, tags.has("p") || tags.has("li") ? "$&" : " $&"), {
    allowedTags: [...tags],
    allowedAttributes: { a: ["href", "title"] },
    transformTags: {
      b: "strong",
      i: "em",
      a: (_tagName, attribs) => {
        // Not in the selection: "span" is never allowed here, so the words stay and the link goes.
        if (!links.has(attribs.href)) return { tagName: "span", attribs: {} };
        const title = links.get(attribs.href);
        return { tagName: "a", attribs: { href: attribs.href, ...(title ? { title } : {}) } };
      },
    },
    textFilter: (text) => text.replace(TYPED_URL, (url) => (urls.has(url) ? url : "")),
  }).trim();
}

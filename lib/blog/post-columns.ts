import { extractText, sanitizeRich } from "@/lib/cms/rich-text";
import { computeReadMinutes } from "@sahan-sac/blog-kit/readtime";

import { autoExcerptOf } from "./excerpt";

// What every write of a post's body shares: the columns derived from it, and
// the row as the audit log keeps it.

/** The columns derived from the raw editor HTML, sanitized here and never taken from the client. */
export function bodyColumns(content: string) {
  const contentHtml = sanitizeRich(content);
  const contentText = extractText(contentHtml);
  return { contentHtml, contentText, autoExcerpt: autoExcerptOf(contentText), readMinutes: computeReadMinutes(contentText) };
}

/**
 * A post row for the audit log, without its body fields (content,
 * contentHtml, contentText: up to hundreds of KB each). Revisions keep the
 * text of every edit, so the audit row only needs what changed around it.
 * Deletes are the exception and keep the full row: until posts have a trash,
 * that audit row is the only copy left.
 */
export function auditView<T extends object>(post: T): Omit<T, "content" | "contentHtml" | "contentText"> {
  const { content: _content, contentHtml: _html, contentText: _text, ...rest } = post as T & {
    content?: unknown;
    contentHtml?: unknown;
    contentText?: unknown;
  };
  return rest;
}

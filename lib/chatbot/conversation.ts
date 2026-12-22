import { isSafeHref } from "@/lib/cms/href";

// The visitor-id cookie's name from before chat-kit had a neutral default;
// keeping it means existing visitors keep their id.
export const CHAT_VISITOR_COOKIE = "sahan_chat_vid";

/** What the chat routes accept as a conversation's id. */
export const CHAT_SESSION_ID = /^[A-Za-z0-9_-]{8,128}$/;

export interface ReplySource {
  title: string;
  /** Null when the stored address is not safe to link to. */
  href: string | null;
}

/** Reads a reply's stored `sources` JSON. A value of any other shape is left out, never thrown on. */
export function readReplySources(value: unknown): ReplySource[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { title, url } = item as { title?: unknown; url?: unknown };
    const href = typeof url === "string" && isSafeHref(url) ? url : null;
    const label = typeof title === "string" && title.trim() ? title : href;
    return label ? [{ title: label, href }] : [];
  });
}

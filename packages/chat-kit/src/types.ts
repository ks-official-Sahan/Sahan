// Inputs the chatbot needs from the host app. The app owns where they come
// from (a settings table, a config file); the package only reads them.

export const CHAT_TONES = ["professional", "friendly", "casual"] as const;
export type ChatTone = (typeof CHAT_TONES)[number];

export const CHAT_REPLY_LENGTHS = ["short", "medium", "long"] as const;
export type ChatReplyLength = (typeof CHAT_REPLY_LENGTHS)[number];

/** Longest personality text that reaches a prompt. */
export const MAX_PERSONALITY_LENGTH = 600;

/** The part of the admin-editable chatbot settings that shapes a reply. */
export interface ChatbotConfig {
  tone: ChatTone;
  greeting?: string;
  /** How replies should sound, in the owner's words. Style only: it comes after the fixed rules and cannot change them. */
  personality?: string;
  /** Default "medium". */
  replyLength?: ChatReplyLength;
}

/** Who the assistant speaks for: the site owner's public identity. */
export interface ChatSite {
  /** Short name visitors use, e.g. "Sahan". */
  author: string;
  authorFullName: string;
  role: string;
  /** Current position, e.g. "Software Engineer at Example Ltd". */
  company: string;
  location: string;
  tagline: string;
  email: string;
  phoneDisplay: string;
  /** Shown when set; a business site usually has none. */
  gitHubUrl?: string;
  siteUrl: string;
  description: string;
  /** What the assistant calls the site, e.g. "portfolio". Default "site". */
  kind?: string;
  /** What visitors may ask about, e.g. "their portfolio, work, projects, skills, experience". Default "their site and work". */
  scope?: string;
  /** How the assistant should format a site link, e.g. "[Project Name](/works) when referencing portfolio content". */
  linkExample?: string;
  /**
   * "person" (default): a personal site, the assistant speaks about its owner.
   * "business": a company site, the assistant speaks for the company
   * (authorFullName is the company name, role its line of business).
   */
  entity?: "person" | "business";
  /** Replaces the tone-based opening line, e.g. "You are Acme's senior property advisor." */
  persona?: string;
  /** Standing guidance from the owner (voice, facts, do and don't), appended after the fixed rules. Empty adds nothing. */
  guidance?: string;
}

/** One earlier turn of the conversation, oldest first. */
export interface ChatTurn {
  role: string;
  content: string;
}

/** A page a reply was based on: title and address as the Knowledge has them. */
export interface ChatSource {
  title: string;
  /** A site path or an https link. */
  url: string;
}

/**
 * One line of a streamed chat reply (newline-delimited JSON). `sentence` texts join, unchanged, into the
 * reply. `replace` takes back everything shown. The last line is always `done` or `error`; a connection that
 * ends without one was cut short. A host may add fields to `done` (sources, the stored reply's id).
 */
export type ChatStreamEvent =
  | { type: "sentence"; text: string }
  | { type: "replace"; text: string }
  | { type: "done"; cutShort: boolean; replyId?: string; sources?: ChatSource[] }
  | { type: "error"; error: string };

/** The Accept header value that asks the chat address for ChatStreamEvent lines. */
export const CHAT_STREAM_TYPE = "application/x-ndjson";

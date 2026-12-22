// The public pages the chatbot settings can tell apart. Pure and free of
// imports: the widget loader ships it to every public page, so nothing heavy
// (zod, the settings schema) may come in through here.

export const CHAT_PAGE_KEYS = ["home", "about", "works", "project", "updates", "post", "contact", "cv", "feedback", "other"] as const;
export type ChatPageKey = (typeof CHAT_PAGE_KEYS)[number];

export const CHAT_PAGE_LABELS: Record<ChatPageKey, string> = {
  home: "Home",
  about: "About",
  works: "Works list",
  project: "One project",
  updates: "Updates list",
  post: "One post",
  contact: "Contact",
  cv: "CV",
  feedback: "Feedback",
  other: "All other pages",
};

export const MAX_SUGGESTED_QUESTIONS = 4;
export const MAX_QUESTION_LENGTH = 120;

const EXACT: Record<string, ChatPageKey> = {
  "/": "home",
  "/about": "about",
  "/works": "works",
  "/updates": "updates",
  "/contact": "contact",
  "/cv": "cv",
  "/feedback": "feedback",
};

/** Which page a path is. A path nobody listed is "other", so a new page follows that choice. */
export function chatPageOf(pathname: string): ChatPageKey {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (Object.hasOwn(EXACT, path)) return EXACT[path];
  if (path.startsWith("/works/")) return "project";
  if (path.startsWith("/updates/")) return "post";
  return "other";
}

/** The part of the chatbot settings the public page needs. The personality text is not in it. */
export interface ChatPageSettings {
  hiddenPages: readonly ChatPageKey[];
  suggestedQuestions: readonly string[];
  pageQuestions: Partial<Record<ChatPageKey, readonly string[]>>;
}

export function chatShownOn(settings: Pick<ChatPageSettings, "hiddenPages">, pathname: string): boolean {
  return !settings.hiddenPages.includes(chatPageOf(pathname));
}

/** The page's own questions, or the general list when it has none. */
export function questionsFor(settings: Pick<ChatPageSettings, "suggestedQuestions" | "pageQuestions">, pathname: string): readonly string[] {
  const own = settings.pageQuestions[chatPageOf(pathname)];
  return own?.length ? own : settings.suggestedQuestions;
}

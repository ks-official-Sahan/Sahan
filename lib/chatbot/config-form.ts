import { fieldErrorsFrom } from "@/lib/actions/state";
import { CHAT_PAGE_KEYS } from "@/lib/chatbot/pages";
import { chatbotConfigSchema, type ChatbotConfig } from "@/lib/settings/schema";

// Reads the Chatbot settings form. Pure, so saving and the Playground (which
// tries settings without saving them) read the same form the same way.

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").replace(/\r\n/g, "\n").trim();

const lines = (formData: FormData, name: string) =>
  text(formData, name)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export type ChatbotConfigFormResult = { ok: true; value: ChatbotConfig } | { ok: false; fieldErrors: Record<string, string> };

/** The settings in the form. Whatever the form does not hold (the switch, the training version) keeps its `current` value. */
export function parseChatbotConfigForm(current: ChatbotConfig, formData: FormData): ChatbotConfigFormResult {
  const shown = new Set(formData.getAll("pages"));
  const parsed = chatbotConfigSchema.safeParse({
    ...current,
    tone: formData.get("tone"),
    greeting: text(formData, "greeting") || undefined,
    // Number("") is 0, which would stop every reply: an empty field is an error instead.
    dailyReplyLimit: Number(text(formData, "dailyReplyLimit") || NaN),
    personality: text(formData, "personality"),
    replyLength: formData.get("replyLength"),
    suggestedQuestions: lines(formData, "suggestedQuestions"),
    pageQuestions: Object.fromEntries(
      CHAT_PAGE_KEYS.map((key) => [key, lines(formData, `pageQuestions.${key}`)] as const).filter(([, questions]) => questions.length > 0)
    ),
    hiddenPages: CHAT_PAGE_KEYS.filter((key) => !shown.has(key)),
  });
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    // Each page has its own field, named pageQuestions.<page>.
    fieldErrors: fieldErrorsFrom(
      parsed.error.issues.map((issue) =>
        issue.path[0] === "pageQuestions" ? { path: [issue.path.slice(0, 2).map(String).join(".")], message: issue.message } : issue
      )
    ),
  };
}

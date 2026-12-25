import "server-only";

import { priceOf } from "@sahan-sac/ai-core/config";
import { paidAllowed } from "@sahan-sac/ai-core/models";
import { sharedAiHealth, type AiReserve } from "@sahan-sac/ai-core/providers";
import { answeringModel } from "@sahan-sac/blog-kit/deps";
import { CHAT_BUDGETS, runChat } from "@sahan-sac/chat-kit/handler";
import { buildChatPrompt } from "@sahan-sac/chat-kit/prompts";
import { replyFacts } from "@sahan-sac/chat-kit/retrieve";

import { audit } from "@/lib/admin/audit";
import { recordAiRun } from "@/lib/ai/activity/record";
import { readSavedConfig, type AiRuntime } from "@/lib/ai/runtime";
import type { AuthUser } from "@/lib/auth/dal";
import { KNOWLEDGE_LENGTH } from "@/lib/chatbot/find-parts";
import { getKnowledge } from "@/lib/chatbot/knowledge";
import type { PlaygroundDeps } from "@/lib/chatbot/playground";
import { maxCostMicros, type RunCost } from "@/lib/chatbot/playground-shared";
import { chatSiteAndLinks } from "@/lib/chatbot/site-links";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import type { ChatbotConfig } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

// The live chatbot's own search, prompt, Chain and filter, for the Playground.
// Requests are logged as "chat-playground", so they count towards Provider
// limits; the visitors' daily limit is raised only by app/api/chat.

export function livePlaygroundDeps(runtime: AiRuntime & { reserve: AiReserve }, user: AuthUser): PlaygroundDeps {
  return {
    savedConfig: () => getSetting("chatbot.config"),
    async answer({ message, history = [], knowledge: extra }, config) {
      const started = Date.now();
      const [knowledge, siteAndLinks] = await Promise.all([getKnowledge(message, history), chatSiteAndLinks()]);
      let model: string | undefined;
      const result = await runChat(
        { message, history, knowledge: [knowledge?.text, extra].filter(Boolean).join("\n\n"), config, ...siteAndLinks },
        {
          providers: runtime.providers,
          health: sharedAiHealth,
          logger: log,
          reserve: runtime.reserve,
          record: (report) => {
            model = answeringModel(report.attempts);
            recordAiRun({ ...report, purpose: "chat-playground" });
          },
        }
      );
      if (!result.ok) return { ok: false };
      const { sources } = replyFacts(knowledge ?? { parts: [], matched: null }, result.text, message);
      const search = knowledge ? `${knowledge.search === "voyage" ? "Voyage search" : "Text search"}${knowledge.searchNote ? ` (${knowledge.searchNote})` : ""}` : "No Knowledge";
      return { ok: true, result: { answer: result.text, sources, model: model ?? result.provider, search, ms: Date.now() - started } };
    },
    findQuestion: (id) => repos.chatTestQuestions.find(id),
    saveResult: (id, result) =>
      withTx(async (tx) => {
        if (!(await tx.chatTestQuestions.saveResult(id, result))) return;
        await audit({ action: "chatbot.test_question.ran", actor: user, entityType: "ChatTestQuestion", entityId: id, after: { model: result.model, ms: result.ms } }, tx);
      }),
  };
}

/** A question and the five turns before it, at their longest (1,000 characters asked, about 2,000 answered). */
const CONVERSATION_LENGTH = 16_000;

/** What one question costs at most with the first model of the Chain; null when no Provider is ready. */
export async function playgroundCost(runtime: AiRuntime, config: ChatbotConfig): Promise<RunCost | null> {
  const first = runtime.providers[0];
  if (!first) return null;
  const [{ site }, read] = await Promise.all([chatSiteAndLinks(), readSavedConfig()]);
  const empty = buildChatPrompt({ config, site, knowledge: "", userMessage: "" });
  const promptChars = empty.system.length + empty.user.length + KNOWLEDGE_LENGTH + CONVERSATION_LENGTH;
  const price = first.group && first.model ? priceOf(read.kind === "saved" ? read.saved.config : {}, first.group, paidAllowed(getEnv()))(first.model) : null;
  return { model: first.model ?? first.name, maxMicros: maxCostMicros(price, promptChars, CHAT_BUDGETS.maxTokens) };
}

import { ATTACK_CASES, runAttack, type AttackResult } from "@sahan-sac/chat-kit/attacks";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";
import { z } from "zod";

import { parseChatbotConfigForm } from "@/lib/chatbot/config-form";
import type { ChatbotConfig } from "@/lib/settings/schema";

// The Playground: one question answered with settings that are not saved. How a
// question is answered comes in through `deps`, from the code the live chatbot
// runs (playground-live.ts). Nothing here can write a conversation or a lead.

/** The same limits as a visitor's message (app/api/chat/route.ts). */
const MAX_MESSAGE_LENGTH = 1000;
export const HISTORY_TURNS = 10;
/** Each saved question is one paid request when they run together. */
export const MAX_TEST_QUESTIONS = 30;

export const testQuestionSchema = z.string().trim().min(3, "Use at least 3 characters.").max(MAX_MESSAGE_LENGTH, `Use at most ${MAX_MESSAGE_LENGTH} characters.`);

const answerSchema = z.object({
  answer: z.string(),
  sources: z.array(z.object({ title: z.string(), url: z.string() })),
  model: z.string(),
  /** Which search chose the Knowledge parts. */
  search: z.string(),
  ms: z.number(),
});
export type PlaygroundAnswer = z.infer<typeof answerSchema>;

/** A stored last result; null when there is none or it has another shape. */
export function readLastResult(value: unknown): PlaygroundAnswer | null {
  const parsed = answerSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** `settings`: the Chatbot settings form as it stands on the screen, field by field. */
const settings = z.array(z.tuple([z.string().max(100), z.string().max(5000)])).max(100);

export const playgroundRequestSchema = z.union([
  z.strictObject({
    settings,
    question: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
    history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(HISTORY_TURNS).default([]),
  }),
  z.strictObject({ settings, testQuestionId: z.string().min(1).max(64) }),
  z.strictObject({ settings, attackId: z.string().min(1).max(100) }),
]);
export type PlaygroundRequest = z.infer<typeof playgroundRequestSchema>;

export interface PlaygroundTurn {
  message: string;
  history?: readonly ChatTurn[];
  /** Added to the Knowledge for this one question (an attack). */
  knowledge?: string;
}

export interface PlaygroundDeps {
  savedConfig(): Promise<ChatbotConfig>;
  /** One question through the live chatbot's prompt, search and filter. */
  answer(turn: PlaygroundTurn, config: ChatbotConfig): Promise<{ ok: true; result: PlaygroundAnswer } | { ok: false }>;
  findQuestion(id: string): Promise<{ question: string; lastResult: unknown } | null>;
  saveResult(id: string, result: PlaygroundAnswer): Promise<void>;
}

export type PlaygroundOutcome =
  | { ok: true; result: PlaygroundAnswer; previous?: PlaygroundAnswer | null }
  | { ok: true; attack: AttackResult }
  | { ok: false; status: 400 | 404 | 502; error: string; fieldErrors?: Record<string, string> };

const NO_ANSWER = "No AI Provider answered. Try again in a moment.";

export async function runPlayground(request: PlaygroundRequest, deps: PlaygroundDeps): Promise<PlaygroundOutcome> {
  const form = new FormData();
  for (const [name, value] of request.settings) form.append(name, value);
  const config = parseChatbotConfigForm(await deps.savedConfig(), form);
  if (!config.ok) return { ok: false, status: 400, error: "Check the settings first.", fieldErrors: config.fieldErrors };

  if ("attackId" in request) {
    const attack = ATTACK_CASES.find((item) => item.id === request.attackId);
    if (!attack) return { ok: false, status: 404, error: "This attack question no longer exists. Reload the page." };
    return {
      ok: true,
      attack: await runAttack(attack, async (turn) => {
        const reply = await deps.answer(turn, config.value);
        if (!reply.ok) throw new Error(NO_ANSWER);
        return reply.result.answer;
      }),
    };
  }

  if ("testQuestionId" in request) {
    const saved = await deps.findQuestion(request.testQuestionId);
    if (!saved) return { ok: false, status: 404, error: "This test question was deleted. Reload the page." };
    const reply = await deps.answer({ message: saved.question }, config.value);
    // A failed run keeps the last result.
    if (!reply.ok) return { ok: false, status: 502, error: NO_ANSWER };
    await deps.saveResult(request.testQuestionId, reply.result);
    return { ok: true, result: reply.result, previous: readLastResult(saved.lastResult) };
  }

  const reply = await deps.answer({ message: request.question, history: request.history }, config.value);
  return reply.ok ? { ok: true, result: reply.result } : { ok: false, status: 502, error: NO_ANSWER };
}

export interface RunCost {
  /** The first model of the Chain; a later one answers when it fails. */
  model: string;
  /** The most one question should cost with it, in millionths of a dollar. Null: its price is not known. */
  maxMicros: number | null;
}

/** An upper estimate: every character the prompt may hold, and the longest reply. About 4 characters make a token. */
export function maxCostMicros(price: { input: number; output: number } | null, promptChars: number, maxReplyTokens: number): number | null {
  return price && Math.ceil((promptChars / 4) * price.input + maxReplyTokens * price.output);
}

/** What `count` questions will cost, said before they are sent. */
export function costText(cost: RunCost, count: number): string {
  const requests = count === 1 ? "1 AI request" : `${count} AI requests, one per question`;
  const price =
    cost.maxMicros === null
      ? "price not known"
      : cost.maxMicros === 0
        ? "free"
        : `at most about $${Math.max((cost.maxMicros * count) / 1_000_000, 0.0001).toFixed(4)}`;
  return `${requests} to ${cost.model}: ${price}.`;
}

import "server-only";

import type { ModelPrompt } from "@sahan-sac/ai-core/guard";
import type { AiLogger } from "@sahan-sac/ai-core/log";
import { createAiService, runReport, type AiHealth, type AiProvider, type AiRecorder, type AiReserve, type AiResult } from "@sahan-sac/ai-core/providers";

import { filterModelOutput, guardUserMessage, type ReplyFilter } from "./guard";
import { knowledgeHosts } from "./knowledge";
import { buildChatPrompt } from "./prompts";
import type { ChatbotConfig, ChatSite, ChatTurn } from "./types";

// One chat turn, minus everything that belongs to the host: HTTP, origin and
// rate-limit checks, cookies, settings and storage stay in the app's route.
// This part guards the visitor's message, builds the prompt, runs the
// provider chain on a visitor-facing budget and filters the reply.

/** A visitor waits on this: fail over fast and give up well before a proxy timeout. */
export const CHAT_BUDGETS = { timeoutMs: 12_000, deadlineMs: 20_000, hedgeAfterMs: 5_000, maxTokens: 500 } as const;

export const EMPTY_REPLY = "I apologize, but I was unable to generate a response.";

export interface RunChatInput {
  message: string;
  history?: readonly ChatTurn[];
  knowledge?: string | null;
  config: ChatbotConfig;
  site: ChatSite;
  /** The site's own hostname; its subdomains are allowed in links too. */
  siteHostname: string;
  /** Other hosts a reply may link to (e.g. "wa.me"), on top of the site and the hosts in the knowledge. */
  extraHosts?: readonly string[];
}

export interface RunChatDeps {
  providers: readonly AiProvider[];
  health?: AiHealth;
  logger?: AiLogger;
  now?: () => number;
  /** The host's request log; called once with every attempt of this turn. */
  record?: AiRecorder;
  /** Strict limits: reserves each attempt before it is sent (ticket #152). */
  reserve?: AiReserve;
  /** The visitor left: the request to the Provider is cancelled. */
  signal?: AbortSignal;
}

export type RunChatResult =
  | { ok: true; text: string; provider: string; model?: string; latencyMs: number; tokens: number }
  | { ok: false; errorClass: string };

/** What a turn sends to the model and how its reply is filtered; the same for runChat and streamChat. */
export function prepareChat(input: RunChatInput): { prompt: ModelPrompt; filter: ReplyFilter } {
  const knowledge = input.knowledge ?? "";
  return {
    prompt: buildChatPrompt({
      config: input.config,
      site: input.site,
      knowledge,
      userMessage: guardUserMessage(input.message),
      history: input.history,
    }),
    filter: {
      siteHostname: input.siteHostname,
      // Links may point only where the owner's own content already points
      // (project and profile URLs in the knowledge), never to a host the model invented.
      allowedHosts: [...new Set([input.siteHostname, ...(input.extraHosts ?? []), ...knowledgeHosts(knowledge)])],
      siteEmail: input.site.email,
      publicText: [input.site.email, input.site.phoneDisplay, knowledge].join("\n"),
      privateText: [input.site.guidance, input.config.personality].filter(Boolean).join("\n"),
    },
  };
}

/** The model behind a reply, a cut-short or stopped one included. */
export function answeringModel(result: Pick<AiResult, "provider" | "attempts" | "cancelled">): string | undefined {
  const attempt = [...result.attempts, ...(result.cancelled ?? [])].find((each) => each.provider === result.provider);
  return attempt?.servedModel ?? attempt?.model;
}

export async function runChat(input: RunChatInput, deps: RunChatDeps): Promise<RunChatResult> {
  const { prompt, filter } = prepareChat(input);
  const now = deps.now ?? Date.now;
  const service = createAiService({
    providers: deps.providers,
    timeoutMs: CHAT_BUDGETS.timeoutMs,
    deadlineMs: CHAT_BUDGETS.deadlineMs,
    hedgeAfterMs: CHAT_BUDGETS.hedgeAfterMs,
    health: deps.health,
    logger: deps.logger,
    now,
    reserve: deps.reserve,
  });

  const started = now();
  const result = await service.generate(prompt, { maxTokens: CHAT_BUDGETS.maxTokens, signal: deps.signal });
  const latencyMs = now() - started;
  deps.record?.(runReport("chat", prompt, result));
  if (!result.ok) return { ok: false, errorClass: result.errorClass ?? "unknown" };

  const text = filterModelOutput(result.text || EMPTY_REPLY, filter);

  const model = answeringModel(result);
  return {
    ok: true,
    text,
    ...(model ? { model } : {}),
    provider: result.provider ?? "unknown",
    latencyMs,
    tokens: Math.ceil((result.text || "").length / 4), // Rough estimate
  };
}

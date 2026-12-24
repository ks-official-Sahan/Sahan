import "server-only";

import { createAiService, runReport, type AiStreamAttempt } from "@sahan-sac/ai-core/providers";

import { filterModelOutput, filterReply, REFUSED_REPLY } from "./guard";
import { CHAT_BUDGETS, EMPTY_REPLY, answeringModel, prepareChat, type RunChatDeps, type RunChatInput } from "./handler";
import { finishedUntil } from "./sentences";

// runChat for a visitor who sees each sentence once it is complete and has passed the filter.

/** Models run one at a time here, so a silent one is left sooner than in runChat. The last one may use the whole deadline. */
const FIRST_SENTENCE_MS = 8_000;

export interface StreamChatDeps extends RunChatDeps {
  /** Receives each filtered sentence, in order. Joined unchanged, they are the reply. */
  onSentence: (text: string) => void;
}

/** `text` is what to store. `refused`: show it instead of every sentence sent. `cut-short`: it is only what was sent. */
export type StreamChatResult =
  | { ok: true; ending: "complete" | "cut-short" | "refused"; text: string; provider: string; model?: string; latencyMs: number; tokens: number }
  | { ok: false; errorClass: string };

export async function streamChat(input: RunChatInput, deps: StreamChatDeps): Promise<StreamChatResult> {
  const { prompt, filter } = prepareChat(input);
  const now = deps.now ?? Date.now;
  const service = createAiService({
    providers: deps.providers,
    timeoutMs: FIRST_SENTENCE_MS,
    deadlineMs: CHAT_BUDGETS.deadlineMs,
    health: deps.health,
    logger: deps.logger,
    now,
    reserve: deps.reserve,
  });

  let sent = "";
  let refused = false;
  // The attempt that is running; the text of one that failed is dropped with it.
  let raw = "";
  let released = 0;
  let attempt: AiStreamAttempt | undefined;

  /** Filters the reply up to `end` as a whole, then sends what is new. */
  const release = (end: number) => {
    if (end <= released || refused) return;
    released = end;
    const passed = filterReply(raw.slice(0, end), filter);
    // Text that would change a sentence already shown fails too: nothing shown is ever edited.
    if (passed === null || !passed.startsWith(sent)) {
      refused = true;
      attempt?.commit();
      attempt?.stop();
      return;
    }
    const sentence = passed.slice(sent.length);
    if (!sentence) return;
    attempt?.commit();
    sent = passed;
    deps.onSentence(sentence);
  };

  const started = now();
  const result = await service.stream(prompt, {
    maxTokens: CHAT_BUDGETS.maxTokens,
    signal: deps.signal,
    open: (next) => {
      attempt = next;
      raw = "";
      released = 0;
      return (text) => {
        raw += text;
        release(finishedUntil(raw, released));
      };
    },
  });
  const latencyMs = now() - started;
  deps.record?.(runReport("chat", prompt, result));

  if (result.ok) {
    release(raw.length);
    if (!sent && !refused) {
      // Nothing was left after the filter: the same stand-in reply as runChat.
      sent = filterModelOutput(raw || EMPTY_REPLY, filter);
      deps.onSentence(sent);
    }
  }
  if (!refused && !sent) return { ok: false, errorClass: result.errorClass ?? "unknown" };
  const model = answeringModel(result);
  return {
    ok: true,
    ...(model ? { model } : {}),
    ending: refused ? "refused" : result.ok ? "complete" : "cut-short",
    text: refused ? REFUSED_REPLY : sent,
    provider: result.provider ?? "unknown",
    latencyMs,
    tokens: Math.ceil(raw.length / 4), // Rough estimate
  };
}

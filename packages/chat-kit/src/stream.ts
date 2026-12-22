import "server-only";

import type { RunChatDeps, RunChatInput } from "./handler";

// runChat for a visitor who sees each sentence once it is complete and has passed the filter.

export interface StreamChatDeps extends RunChatDeps {
  /** Receives each filtered sentence, in order. */
  onSentence: (text: string) => void;
  /** The visitor left: the request to the Provider is cancelled. */
  signal?: AbortSignal;
}

/** `text` is what to store. `refused`: show it instead of every sentence sent. `cut-short`: it is only what was sent. */
export type StreamChatResult =
  | { ok: true; ending: "complete" | "cut-short" | "refused"; text: string; provider: string; latencyMs: number; tokens: number }
  | { ok: false; errorClass: string };

export async function streamChat(input: RunChatInput, deps: StreamChatDeps): Promise<StreamChatResult> {
  throw new Error("not built yet");
}

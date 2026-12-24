import type { StreamChatDeps, StreamChatResult } from "@sahan-sac/chat-kit/stream";
import type { ChatStreamEvent } from "@sahan-sac/chat-kit/types";

// The streamed form of /api/chat: one ChatStreamEvent per line.

type Run = (deps: Required<Pick<StreamChatDeps, "onSentence" | "signal">>) => Promise<StreamChatResult>;

/** Starts `run` and writes its events. `failure` is what the visitor reads when no Provider could answer; `replyId` goes out with `done`. `finished` never rejects; it also resolves after the visitor left. */
export function streamReply(run: Run, visitor: AbortSignal, failure: string, replyId?: string): { body: ReadableStream<Uint8Array>; finished: Promise<StreamChatResult> } {
  const encoder = new TextEncoder();
  // The connection closing shows on the request's signal, on the body's cancel(), or on both.
  const left = new AbortController();
  const signal = AbortSignal.any([visitor, left.signal]);
  let finished!: Promise<StreamChatResult>;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (...events: ChatStreamEvent[]) => {
        if (signal.aborted) return;
        for (const event of events) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      finished = run({ onSentence: (text) => write({ type: "sentence", text }), signal })
        .catch((error): StreamChatResult => ({ ok: false, errorClass: error instanceof Error ? error.name : "unknown" }))
        .then((result) => {
          if (!result.ok) write({ type: "error", error: failure });
          else if (result.ending === "refused") write({ type: "replace", text: result.text }, { type: "done", cutShort: false, replyId });
          else write({ type: "done", cutShort: result.ending === "cut-short", replyId });
          if (!left.signal.aborted) controller.close();
          return result;
        });
    },
    cancel() {
      left.abort();
    },
  });
  return { body, finished };
}

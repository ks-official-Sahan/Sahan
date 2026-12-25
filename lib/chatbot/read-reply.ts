import { CHAT_STREAM_TYPE, type ChatSource, type ChatStreamEvent } from "@sahan-sac/chat-kit/types";

// What the widget makes of an /api/chat answer: a stream of events, or one JSON body
// (every refusal before the stream starts, and a host that does not stream).

export type ChatReply =
  /** `replyId`: what a rating is sent with; absent when the reply cannot be rated. */
  | { ok: true; reply: string; cutShort: boolean; replyId?: string; sources?: ChatSource[] }
  /** `contact`: show the contact options under the message. */
  | { ok: false; error: string; contact: boolean };

export const GENERIC_ERROR = "Sorry, I encountered an error. Please try again.";
const RATE_LIMITED = "Too many requests. Please wait a moment before trying again.";

const withSources = (sources: ChatSource[] | undefined) => (sources?.length ? { sources } : {});

/** `onText` receives the whole reply so far, each time it grows or is replaced. */
export async function readReply(response: Response, onText: (text: string) => void): Promise<ChatReply> {
  if (response.ok && response.body && response.headers.get("content-type")?.includes(CHAT_STREAM_TYPE)) {
    return readStream(response.body, onText);
  }
  const body = (await response.json().catch(() => null)) as { response?: string; replyId?: string; sources?: ChatSource[]; error?: string; contact?: boolean } | null;
  if (response.ok && typeof body?.response === "string") return { ok: true, reply: body.response, cutShort: false, ...(body.replyId ? { replyId: body.replyId } : {}), ...withSources(body.sources) };
  // 429 and 503 carry a message the visitor can act on; anything else stays generic.
  const actionable = response.status === 429 ? body?.error || RATE_LIMITED : response.status === 503 ? body?.error : undefined;
  return { ok: false, error: actionable || GENERIC_ERROR, contact: body?.contact === true };
}

async function readStream(body: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<ChatReply> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line) as ChatStreamEvent;
        if (event.type === "done") return { ok: true, reply: text, cutShort: event.cutShort, ...(event.replyId ? { replyId: event.replyId } : {}), ...withSources(event.sources) };
        if (event.type === "error") return { ok: false, error: event.error, contact: true };
        text = event.type === "replace" ? event.text : text + event.text;
        onText(text);
      }
    }
  } catch {
    // The connection broke: same as a stream that stops without its last event.
  } finally {
    void reader.cancel().catch(() => {});
  }
  return text ? { ok: true, reply: text, cutShort: true } : { ok: false, error: GENERIC_ERROR, contact: true };
}

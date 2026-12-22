import assert from "node:assert/strict";
import { test } from "node:test";

import type { StreamChatResult } from "@sahan-sac/chat-kit/stream";
import { CHAT_STREAM_TYPE } from "@sahan-sac/chat-kit/types";

import { readReply } from "./read-reply";
import { streamReply } from "./stream-response";

// The two ends of the streamed /api/chat (ticket #167), joined as the browser joins them.

const DONE = { provider: "a", latencyMs: 1, tokens: 1 };
const streamed = (body: BodyInit) => new Response(body, { headers: { "content-type": CHAT_STREAM_TYPE } });

async function turn(sentences: string[], result: StreamChatResult | Error, replyId?: string) {
  const { body, finished } = streamReply(async ({ onSentence }) => {
    sentences.forEach(onSentence);
    if (result instanceof Error) throw result;
    return result;
  }, new AbortController().signal, "Get in touch:", replyId);
  const seen: string[] = [];
  const reply = await readReply(streamed(body), (text) => seen.push(text));
  return { reply, seen, finished: await finished };
}

test("a complete reply grows sentence by sentence", async () => {
  const { reply, seen } = await turn(["One.", " Two."], { ok: true, ending: "complete", text: "One. Two.", ...DONE });
  assert.deepEqual(seen, ["One.", "One. Two."]);
  assert.deepEqual(reply, { ok: true, reply: "One. Two.", cutShort: false });
});

test("a refusal replaces every sentence shown", async () => {
  const { reply } = await turn(["One."], { ok: true, ending: "refused", text: "I cannot.", ...DONE });
  assert.deepEqual(reply, { ok: true, reply: "I cannot.", cutShort: false });
});

test("a cut reply keeps its sentences and says so", async () => {
  const { reply } = await turn(["One."], { ok: true, ending: "cut-short", text: "One.", ...DONE });
  assert.deepEqual(reply, { ok: true, reply: "One.", cutShort: true });
});

test("every stored reply brings the id its rating is sent with", async () => {
  for (const ending of ["complete", "refused", "cut-short"] as const) {
    const { reply } = await turn(["One."], { ok: true, ending, text: "One.", ...DONE }, "reply-1");
    assert.equal(reply.ok && reply.replyId, "reply-1");
  }
});

test("no reply at all, or a crash, offers the contact options", async () => {
  for (const failure of [{ ok: false, errorClass: "http_500" } as const, new Error("boom")]) {
    const { reply, finished } = await turn([], failure);
    assert.deepEqual(reply, { ok: false, error: "Get in touch:", contact: true });
    assert.equal(finished.ok, false);
  }
});

test("a connection that ends without its last event", async () => {
  assert.deepEqual(await readReply(streamed('{"type":"sentence","text":"One."}\n{"type":"sen'), () => {}), { ok: true, reply: "One.", cutShort: true });
  const empty = await readReply(streamed(""), () => {});
  assert.equal(!empty.ok && empty.contact, true);
});

test("the visitor leaving aborts the run", async () => {
  let signal!: AbortSignal;
  const { body, finished } = streamReply((deps) => {
    signal = deps.signal;
    return new Promise((resolve) => deps.signal.addEventListener("abort", () => resolve({ ok: false, errorClass: "aborted" })));
  }, new AbortController().signal, "Get in touch:");
  await body.cancel();
  assert.equal(signal.aborted, true);
  assert.deepEqual(await finished, { ok: false, errorClass: "aborted" });
});

test("JSON answers: today's reply, the daily limit's contact fallback, a rate limit, anything else", async () => {
  const read = (body: unknown, status = 200) => readReply(Response.json(body, { status }), () => assert.fail("not a stream"));
  assert.deepEqual(await read({ response: "Hi", sessionId: "s" }), { ok: true, reply: "Hi", cutShort: false });
  assert.deepEqual(await read({ response: "Hi", replyId: "reply-1" }), { ok: true, reply: "Hi", cutShort: false, replyId: "reply-1" });
  assert.deepEqual(await read({ error: "Get in touch:", contact: true }, 503), { ok: false, error: "Get in touch:", contact: true });
  assert.deepEqual(await read({ error: "Too many requests" }, 429), { ok: false, error: "Too many requests", contact: false });
  const other = await read({ error: "Internal server error" }, 500);
  assert.equal(!other.ok && other.error.includes("Internal"), false);
});

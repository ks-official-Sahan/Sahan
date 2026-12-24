import assert from "node:assert/strict";
import { test } from "node:test";

import type { StreamChatResult } from "@sahan-sac/chat-kit/stream";
import { CHAT_STREAM_TYPE } from "@sahan-sac/chat-kit/types";

import { NextResponse } from "next/server";

import { signConversationCookie, verifyConversationCookie } from "./conversation-cookie";
import { readReply } from "./read-reply";
import { withChatHeaders } from "./response";
import { streamReply } from "./stream-response";

// The two ends of the streamed /api/chat (ticket #167), joined as the browser joins them.

const DONE = { provider: "a", latencyMs: 1, tokens: 1 };
const streamed = (body: BodyInit) => new Response(body, { headers: { "content-type": CHAT_STREAM_TYPE } });

async function turn(sentences: string[], result: StreamChatResult | Error, replyId?: string) {
  const { body, finished } = streamReply(async ({ onSentence }) => {
    sentences.forEach(onSentence);
    if (result instanceof Error) throw result;
    return result;
  }, new AbortController().signal, "Get in touch:", () => ({ ...(replyId ? { replyId } : {}) }));
  const seen: string[] = [];
  const reply = await readReply(streamed(body), (text) => seen.push(text));
  return { reply, seen, finished: await finished };
}

test("a complete reply grows sentence by sentence", async () => {
  const { reply, seen } = await turn(["One.", " Two."], { ok: true, ending: "complete", text: "One. Two.", ...DONE });
  assert.deepEqual(seen, ["One.", "One. Two."]);
  assert.deepEqual(reply, { ok: true, reply: "One. Two.", cutShort: false });
});

test("sources come with the last event, made from the final text", async () => {
  const sources = [{ title: "Shop", url: "/works/shop" }];
  const texts: string[] = [];
  const { body } = streamReply(async () => ({ ok: true, ending: "complete", text: "One.", ...DONE }), new AbortController().signal, "Failed", (text) => {
    texts.push(text);
    return { sources };
  });
  const reply = await readReply(streamed(body), () => {});
  assert.deepEqual(texts, ["One."]);
  assert.deepEqual(reply.ok && reply.sources, sources);
  const json = await readReply(Response.json({ response: "Hi", sessionId: "s", sources }), () => {});
  assert.deepEqual(json.ok && json.sources, sources);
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

test("a streamed answer carries the signed conversation cookie in its headers, before any event", async () => {
  // A run that never answers: everything read here is there before the first byte.
  const { body } = streamReply(() => new Promise(() => {}), new AbortController().signal, "Get in touch:");
  const conversation = signConversationCookie("session-12345", "test-secret");
  const response = withChatHeaders(new NextResponse(body, { headers: { "content-type": CHAT_STREAM_TYPE } }), { visitor: "v", conversation }, true);
  const cookies = response.headers.getSetCookie();
  const header = cookies.find((cookie) => cookie.startsWith("sahan_chat_conv="))!;
  assert.match(header, /HttpOnly/i);
  assert.match(header, /Secure/i);
  assert.equal(verifyConversationCookie(response.cookies.get("sahan_chat_conv")?.value, "test-secret"), "session-12345");
  assert.ok(cookies.some((cookie) => cookie.startsWith("sahan_chat_vid=")));
  assert.equal(response.headers.get("content-type"), CHAT_STREAM_TYPE);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  await body.cancel();
});

test("a JSON answer carries both cookies too: neither replaces the other", () => {
  const cookies = withChatHeaders(NextResponse.json({}), { visitor: "v", conversation: "c" }, true).headers.getSetCookie();
  assert.deepEqual(cookies.map((cookie) => cookie.split(";")[0]).sort(), ["sahan_chat_conv=c", "sahan_chat_vid=v"]);
});

test("no conversation cookie when the conversation is not new", () => {
  assert.deepEqual(withChatHeaders(NextResponse.json({}), {}, true).headers.getSetCookie(), []);
});

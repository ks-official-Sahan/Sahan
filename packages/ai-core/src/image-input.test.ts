import assert from "node:assert/strict";
import { test } from "node:test";

import type { ModelPrompt } from "./guard";
import { acceptsImages } from "./models";
import { anthropicProvider, createAiService, geminiProvider, openAiCompatibleProvider, type AiProvider, type AiReserveCall } from "./providers";

const PROMPT: ModelPrompt = { system: "sys", user: "user", image: { mimeType: "image/png", base64: "AAAA" } };

function recorder(body: unknown) {
  const sent: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (_input: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { sent, fetchImpl };
}

test("only models known to read a picture accept images", () => {
  assert.equal(acceptsImages({ group: "gemini", model: "gemini-2.5-flash" }), true);
  assert.equal(acceptsImages({ group: "anthropic-2", model: "claude-opus-5-6" }), true);
  assert.equal(acceptsImages({ group: "mistral", model: "mistral-small-latest" }), false);
  assert.equal(acceptsImages({ group: "openai", model: "gpt-3.5-turbo" }), false);
  assert.equal(acceptsImages({ model: "gemini-2.5-flash" }), false);
});

test("Gemini, Claude and an OpenAI-compatible API are each sent the picture", async () => {
  const gemini = recorder({ candidates: [{ content: { parts: [{ text: "ok" }] } }] });
  await geminiProvider({ apiKey: "fake-key", fetchImpl: gemini.fetchImpl }).generate(PROMPT);
  assert.deepEqual(gemini.sent[0]!.contents, [{ role: "user", parts: [{ inlineData: { mimeType: "image/png", data: "AAAA" } }, { text: "user" }] }]);

  const claude = recorder({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
  await anthropicProvider({ apiKey: "fake-key", model: "claude-opus-5-6", fetchImpl: claude.fetchImpl }).generate(PROMPT);
  assert.deepEqual(claude.sent[0]!.messages, [
    { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }, { type: "text", text: "user" }] },
  ]);

  const openai = recorder({ id: "1", model: "gpt-5", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] });
  const outcome = await openAiCompatibleProvider({ name: "openai", apiKey: "fake-key", baseUrl: "https://api.example.test/v1", model: "gpt-5", fetch: openai.fetchImpl }).generate(PROMPT);
  assert.equal(outcome.ok, true);
  assert.match(JSON.stringify(openai.sent[0]!.messages), /data:image\/png;base64,AAAA/);
});

test("a prompt with a picture never reaches a text-only provider", async () => {
  const asked: string[] = [];
  const fake = (group: string, model: string): AiProvider => ({
    name: group,
    group,
    model,
    generate: async () => {
      asked.push(group);
      return { ok: true, text: "seen" };
    },
  });
  const both = await createAiService({ providers: [fake("groq", "openai/gpt-oss-20b"), fake("gemini", "gemini-2.5-flash")] }).generate(PROMPT);
  assert.equal(both.provider, "gemini");
  const none = await createAiService({ providers: [fake("groq", "openai/gpt-oss-20b")] }).generate(PROMPT);
  assert.equal(none.errorClass, "no_provider");
  assert.deepEqual(asked, ["gemini"]);
});

test("a picture is reserved as an image, so a token limit it cannot be counted against refuses it", async () => {
  const calls: AiReserveCall[] = [];
  const provider: AiProvider = { name: "gemini", group: "gemini", model: "gemini-2.5-flash", generate: async () => ({ ok: true, text: "seen" }) };
  const service = createAiService({
    providers: [provider],
    reserve: async (call) => {
      calls.push(call);
      return { ok: false };
    },
  });
  assert.equal((await service.generate(PROMPT, { maxTokens: 100 })).errorClass, "limit_reached");
  assert.equal(calls[0]!.image, true);
});

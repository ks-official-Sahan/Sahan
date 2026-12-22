import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAiEnv } from "./env";
import type { ModelPrompt } from "./guard";
import { anthropicProvider, createAiService, geminiProvider, openAiCompatibleProvider, realProviders } from "./providers";

/** Not a real key: a placeholder the tests look for in requests. */
const FAKE = "fake-key";
const PROMPT: ModelPrompt = { system: "sys", user: "user" };

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

/** A fake fetch that records each request and answers with `reply` (status and JSON body). */
function recorder(reply: { status?: number; body: unknown } | ((sent: Sent) => { status?: number; body: unknown })) {
  const sent: Sent[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const record: Sent = {
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: JSON.parse(String(init?.body)),
    };
    sent.push(record);
    const answer = typeof reply === "function" ? reply(record) : reply;
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { sent, fetchImpl };
}

const claudeText = (text: string, stop_reason = "end_turn") => ({ content: [{ type: "text", text }], stop_reason });

// ─── Characterization: today's Claude request, captured before the SDK switch ──

test("characterization: a Claude call without effort sends today's body and headers", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("hi") });
  const outcome = await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { maxTokens: 500 });

  assert.deepEqual(outcome, { ok: true, text: "hi" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(sent[0].headers["x-api-key"], FAKE);
  assert.equal(sent[0].headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(sent[0].body, {
    model: "claude-opus-5-6",
    max_tokens: 500,
    system: "sys",
    messages: [{ role: "user", content: "user" }],
  });
});

test("characterization: without effort, JSON mode only appends the instruction to system, and the default cap is 1800", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("{}") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-sonnet-5-5", fetchImpl }).generate(PROMPT, { jsonMode: { schema: { type: "OBJECT" } } });

  assert.deepEqual(sent[0].body, {
    model: "claude-sonnet-5-5",
    max_tokens: 1800,
    system: "sys\n\nReply with one JSON value only, no prose and no code fences.",
    messages: [{ role: "user", content: "user" }],
  });
});

test("characterization: the chain sends the Claude body from realProviders with its configured model", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("from claude") });
  const env = parseAiEnv({ ANTHROPIC_API_KEY: FAKE, AI_ALLOW_PAID: "1", AI_PROVIDER_ORDER_CHAT: "anthropic", CHAT_ANTHROPIC_MODEL: "claude-test" });
  const result = await createAiService({ providers: realProviders(env, "chat", fetchImpl), logger: { warn: () => undefined } }).generate(PROMPT, { maxTokens: 50 });

  assert.equal(result.text, "from claude");
  assert.deepEqual(sent[0].body, { model: "claude-test", max_tokens: 50, system: "sys", messages: [{ role: "user", content: "user" }] });
});

// ─── Behaviour the SDK adapter adds (red until the adapter is switched) ────────

test("effort goes to output_config for a model that accepts it, with headroom added to max_tokens", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("ok") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { maxTokens: 500, effort: "medium" });

  assert.equal(sent[0].body.max_tokens, 500 + 4000); // medium headroom
  assert.deepEqual(sent[0].body.output_config, { effort: "medium" });
  for (const key of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) assert.equal(key in sent[0].body, false, key);
});

test("effort is dropped, with no headroom, for a model that does not accept it", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("ok") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-haiku-4-5", fetchImpl }).generate(PROMPT, { maxTokens: 500, effort: "high" });

  assert.equal(sent[0].body.max_tokens, 500);
  assert.equal("output_config" in sent[0].body, false);
  assert.equal("fallbacks" in sent[0].body, false);
});

test("the refusal fallback is on for Opus and Sonnet with effort, not for Haiku", async () => {
  const opus = recorder({ body: claudeText("ok") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl: opus.fetchImpl }).generate(PROMPT, { effort: "low" });
  assert.equal(opus.sent[0].body.fallbacks, "default");
  assert.match(opus.sent[0].headers["anthropic-beta"], /server-side-fallback-2026-07-01/);

  const sonnet = recorder({ body: claudeText("ok") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-sonnet-5-6", fetchImpl: sonnet.fetchImpl }).generate(PROMPT, { effort: "low" });
  assert.equal(sonnet.sent[0].body.fallbacks, "default");

  const haiku = recorder({ body: claudeText("ok") });
  await anthropicProvider({ apiKey: FAKE, model: "claude-haiku-5-5", fetchImpl: haiku.fetchImpl }).generate(PROMPT, { effort: "low" });
  assert.equal("fallbacks" in haiku.sent[0].body, false);
  assert.deepEqual(haiku.sent[0].body.output_config, { effort: "low" });
});

test("JSON with effort: output_config.format carries the schema converted to closed JSON Schema", async () => {
  const { sent, fetchImpl } = recorder({ body: claudeText("{}") });
  const schema = {
    type: "OBJECT",
    properties: {
      title: { type: "STRING" },
      tags: { type: "ARRAY", items: { type: "STRING" } },
      image: { type: "OBJECT", properties: { alt: { type: "STRING", nullable: true } }, required: ["alt"], propertyOrdering: ["alt"] },
    },
    required: ["title", "tags"],
    propertyOrdering: ["title", "tags", "image"],
  };
  await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { effort: "high", jsonMode: { schema } });

  assert.deepEqual(sent[0].body.output_config, {
    effort: "high",
    format: {
      type: "json_schema",
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          image: {
            type: "object",
            properties: { alt: { type: ["string", "null"] } },
            required: ["alt"],
            additionalProperties: false,
          },
        },
        required: ["title", "tags"],
        additionalProperties: false,
      },
    },
  });
  assert.equal(sent[0].body.system, "sys"); // native format replaces the system-prompt instruction
});

test("retries are off: one request, and a 500 is a classified failure", async () => {
  const { sent, fetchImpl } = recorder({ status: 500, body: { type: "error", error: { type: "api_error", message: "boom" } } });
  const outcome = await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { effort: "low" });

  assert.equal(sent.length, 1);
  assert.deepEqual(outcome, { ok: false, errorClass: "http_500", retryable: true, status: 500 });
});

test("refusal, max_tokens and schema_enforcement_failed are retryable classified failures", async () => {
  for (const [stop, errorClass] of [
    ["refusal", "refused"],
    ["max_tokens", "truncated"],
    ["schema_enforcement_failed", "schema_enforcement_failed"],
  ] as const) {
    const { fetchImpl } = recorder({ body: claudeText("partial", stop) });
    const outcome = await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { effort: "low" });
    assert.deepEqual(outcome, { ok: false, errorClass, retryable: true }, stop);
  }
});

test("an abort signal stops the Claude request and is a timeout, not a transport failure", async () => {
  const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })) as unknown as typeof fetch;
  const controller = new AbortController();
  const pending = anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl }).generate(PROMPT, { signal: controller.signal });
  controller.abort();
  assert.deepEqual(await pending, { ok: false, errorClass: "timeout", retryable: true });
});

test("usage and the served model come back on success for Claude, Gemini and OpenAI-compatible APIs", async () => {
  const claude = recorder({ body: { ...claudeText("a"), model: "claude-opus-5-6", usage: { input_tokens: 11, output_tokens: 7 } } });
  assert.deepEqual(
    await anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl: claude.fetchImpl }).generate(PROMPT),
    { ok: true, text: "a", usage: { inputTokens: 11, outputTokens: 7 }, servedModel: "claude-opus-5-6" }
  );

  const gemini = recorder({
    body: {
      candidates: [{ content: { parts: [{ text: "g" }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3 },
      modelVersion: "gemini-2.5-flash-001",
    },
  });
  assert.deepEqual(
    await geminiProvider({ apiKey: FAKE, model: "gemini-2.5-flash", fetchImpl: gemini.fetchImpl }).generate(PROMPT),
    { ok: true, text: "g", usage: { inputTokens: 10, outputTokens: 8 }, servedModel: "gemini-2.5-flash-001" }
  );

  const openai = recorder({
    body: {
      id: "x",
      object: "chat.completion",
      created: 1,
      model: "gpt-test",
      choices: [{ index: 0, message: { role: "assistant", content: "o" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 },
    },
  });
  const compatible = await openAiCompatibleProvider({ name: "openai", apiKey: FAKE, baseUrl: "https://example.test/v1", model: "gpt-test", fetch: openai.fetchImpl }).generate(PROMPT);
  assert.equal(compatible.ok, true);
  assert.deepEqual(compatible.ok && { usage: compatible.usage, servedModel: compatible.servedModel }, { usage: { inputTokens: 7, outputTokens: 2 }, servedModel: "gpt-test" });
});

test("a chain attempt records the model, effort and usage; group, model and effort pass through", async () => {
  const { fetchImpl } = recorder({ body: { ...claudeText("c"), model: "claude-opus-4-8", usage: { input_tokens: 3, output_tokens: 4 } } });
  const provider = anthropicProvider({ apiKey: FAKE, model: "claude-opus-5-6", fetchImpl });
  const tagged = { ...provider, group: "anthropic", model: "claude-opus-5-6", effort: "medium" as const };
  const result = await createAiService({ providers: [tagged], logger: { warn: () => undefined } }).generate(PROMPT, { effort: "medium" });

  assert.equal(result.ok, true);
  assert.deepEqual(result.attempts[0], {
    provider: "anthropic",
    group: "anthropic",
    ok: true,
    ms: result.attempts[0].ms,
    model: "claude-opus-5-6",
    servedModel: "claude-opus-4-8",
    effort: "medium",
    usage: { inputTokens: 3, outputTokens: 4 },
  });
});

test("realProviders gives each provider its adapter id as group", () => {
  const env = parseAiEnv({ GEMINI_API_KEY: FAKE, NVIDIA_API_KEY: FAKE });
  assert.deepEqual(realProviders(env, "blog").map((provider) => provider.group), ["gemini", "nvidia"]);
});

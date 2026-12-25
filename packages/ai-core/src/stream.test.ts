import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";

import { realProviders } from "./adapters";
import type { AiEnv } from "./env";
import type { AiLogger } from "./log";
import type { ModelPrompt } from "./guard";
import {
  anthropicProvider,
  createAiHealth,
  createAiService,
  geminiProvider,
  openAiCompatibleProvider,
  openRouterProvider,
  vertexProvider,
  type AiOutcome,
  type AiProvider,
  type AiServiceDeps,
  type AiStreamAttempt,
} from "./providers";

// The streaming form of the engine (ticket #167): pieces, fallback only before commit, cancelling, limits, time.

const PROMPT: ModelPrompt = { system: "sys", user: "user" };
const USAGE = { inputTokens: 10, outputTokens: 5 };
const silent: AiLogger = { warn() {} };
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** Streams `pieces`, then answers `end` (default: a success with all of them). */
function streaming(name: string, pieces: string[], end?: AiOutcome, extra: Partial<AiProvider> = {}): AiProvider {
  return {
    name,
    generate: async () => assert.fail("generate must not be called on a provider that streams"),
    stream: async (_prompt, { onText }) => {
      for (const piece of pieces) onText(piece);
      return end ?? { ok: true, text: pieces.join(""), usage: USAGE };
    },
    ...extra,
  };
}

/** Sends one piece, then waits until it is cancelled. */
function hanging(name: string, seen: { aborted?: boolean } = {}): AiProvider {
  return streaming(name, [], undefined, {
    stream: (_prompt, { onText, signal }) => {
      const cancelled = new Promise<never>((_, reject) => signal!.addEventListener("abort", () => { seen.aborted = true; reject(new Error("aborted")); }));
      onText("Hi. ");
      return cancelled;
    },
  });
}

/** Runs a stream; `onPiece` decides about commit and stop. */
async function run(deps: Omit<AiServiceDeps, "logger">, onPiece: (attempt: AiStreamAttempt, text: string) => void = (a) => a.commit(), signal?: AbortSignal) {
  const received: string[] = [];
  const result = await createAiService({ logger: silent, ...deps }).stream(PROMPT, {
    maxTokens: 100,
    signal,
    open: (attempt) => (text) => {
      received.push(`${attempt.provider}:${text}`);
      onPiece(attempt, text);
    },
  });
  return { result, received };
}

const FAILED: AiOutcome = { ok: false, errorClass: "http_500", retryable: true, status: 500 };

test("pieces arrive in order and the reply is their sum", async () => {
  const { result, received } = await run({ providers: [streaming("a", ["Hello ", "there."])] });
  assert.deepEqual(received, ["a:Hello ", "a:there."]);
  assert.equal(result.ok, true);
  assert.equal(result.text, "Hello there.");
  assert.equal(result.committed, true);
  assert.deepEqual(result.attempts[0].usage, USAGE);
});

test("a provider that cannot stream gives its reply as one piece", async () => {
  const { result, received } = await run({ providers: [{ name: "a", generate: async () => ({ ok: true, text: "Whole reply." }) }] });
  assert.deepEqual(received, ["a:Whole reply."]);
  assert.equal(result.ok, true);
});

test("before commit the next model takes over; after it nobody does", async () => {
  const providers = [streaming("a", ["Half"], FAILED), streaming("b", ["Full."])];
  const before = await run({ providers }, (attempt) => attempt.provider === "b" && attempt.commit());
  assert.equal(before.result.provider, "b");
  assert.deepEqual(before.received, ["a:Half", "b:Full."]);

  const after = await run({ providers });
  assert.deepEqual(after.received, ["a:Half"]);
  assert.equal(after.result.ok, false);
  assert.equal(after.result.provider, "a");
  assert.equal(after.result.errorClass, "http_500");
  assert.equal(after.result.committed, true);
});

test("a failure cools the model down; a key failure cools its whole group", async () => {
  const health = createAiHealth();
  const busy: AiOutcome = { ok: false, errorClass: "http_429", retryable: true, status: 429 };
  await run({ providers: [streaming("a", [], busy), streaming("b", ["ok"])], health });
  assert.ok(health.cooldownUntil.has("a"));

  const unauthorized: AiOutcome = { ok: false, errorClass: "http_401", retryable: true, status: 401 };
  const { result, received } = await run({
    providers: [streaming("c1", [], unauthorized, { group: "c" }), streaming("c2", ["no"], undefined, { group: "c" }), streaming("d", ["yes"])],
  });
  assert.equal(result.provider, "d");
  assert.deepEqual(received, ["d:yes"]);
});

test("a visitor who leaves cancels the request: no cooldown, no next model, recorded as cancelled", async () => {
  const seen: { aborted?: boolean } = {};
  const health = createAiHealth();
  const visitor = new AbortController();
  const settled: unknown[] = [];
  const reserve = async () => ({ ok: true as const, settle: async (usage: unknown) => void settled.push(usage) });
  const { result, received } = await run({ providers: [hanging("a", seen), streaming("b", ["no"])], health, reserve }, () => visitor.abort(), visitor.signal);
  assert.equal(seen.aborted, true);
  assert.equal(result.errorClass, "aborted");
  assert.deepEqual(received, ["a:Hi. "]);
  assert.deepEqual(result.attempts, []);
  assert.equal(result.cancelled?.[0].provider, "a");
  assert.equal(health.cooldownUntil.size, 0);
  // Its use is unknown, so the reserved amount stands.
  assert.deepEqual(settled, []);
});

test("a visitor who leaves during the reservation: nothing is sent and the tokens are given back", async () => {
  const visitor = new AbortController();
  const settled: unknown[] = [];
  const { result, received } = await run(
    {
      providers: [streaming("a", ["no"])],
      reserve: async () => {
        visitor.abort();
        return { ok: true, settle: async (usage) => void settled.push(usage) };
      },
    },
    undefined,
    visitor.signal
  );
  assert.equal(result.errorClass, "aborted");
  assert.deepEqual(received, []);
  assert.deepEqual(settled, [{ inputTokens: 0, outputTokens: 0 }]);
});

test("stop() ends the reply: later pieces are dropped, and a use reported anyway still settles", async () => {
  const health = createAiHealth();
  const settled: unknown[] = [];
  const { result, received } = await run(
    { providers: [streaming("a", ["bad", "more"]), streaming("b", ["no"])], health, reserve: async () => ({ ok: true, settle: async (usage) => void settled.push(usage) }) },
    (attempt) => attempt.stop()
  );
  await tick();
  assert.deepEqual(received, ["a:bad"]);
  assert.equal(result.ok, false);
  assert.equal(result.errorClass, "stopped");
  assert.equal(health.cooldownUntil.size, 0);
  assert.deepEqual(settled, [USAGE]);
});

test("strict limits: a refused model is not asked, and a success settles once", async () => {
  const settled: unknown[] = [];
  const { result, received } = await run({
    providers: [streaming("full", ["no"]), streaming("free", ["yes"])],
    reserve: async (call) => (call.provider === "full" ? { ok: false } : { ok: true, settle: async (usage) => void settled.push(usage) }),
  });
  assert.deepEqual(received, ["free:yes"]);
  assert.equal(result.attempts[0].errorClass, "limit_reached");
  assert.deepEqual(settled, [USAGE]);

  const noPort = await run({ providers: [streaming("strict", ["no"], undefined, { strictLimit: true })] });
  assert.equal(noPort.result.errorClass, "limit_reached");
});

test("a picture goes only to a model that accepts it, and its reservation says so", async () => {
  const reserved: unknown[] = [];
  const result = await createAiService({
    logger: silent,
    providers: [streaming("text-only", ["no"]), streaming("sees", ["yes"], undefined, { group: "gemini", model: "gemini-3.5-flash" })],
    reserve: async (call) => {
      reserved.push([call.provider, call.image]);
      return { ok: true, settle: async () => {} };
    },
  }).stream({ ...PROMPT, image: { mimeType: "image/png", base64: "AA==" } }, { maxTokens: 100, open: (attempt) => () => attempt.commit() });
  assert.equal(result.provider, "sees");
  assert.deepEqual(reserved, [["sees", true]]);
});

test("timeoutMs is the wait for commit; deadlineMs ends a committed reply", async () => {
  const quiet = await run({ providers: [hanging("a"), streaming("b", ["yes"])], timeoutMs: 20, deadlineMs: 2_000 }, (attempt) => attempt.provider === "b" && attempt.commit());
  assert.equal(quiet.result.provider, "b");
  assert.equal(quiet.result.attempts[0].errorClass, "timeout");

  const started = Date.now();
  const long = await run({ providers: [hanging("a"), streaming("b", ["no"])], timeoutMs: 20, deadlineMs: 400 });
  assert.equal(long.result.errorClass, "timeout");
  assert.equal(long.result.committed, true);
  assert.ok(Date.now() - started >= 300, "a committed reply runs past timeoutMs");
});

test("the last model that can answer may use the rest of the deadline before its first piece", async () => {
  const slow = (name: string) => streaming(name, [], undefined, {
    stream: async (_prompt, { onText }) => {
      await tick(80);
      onText("Late.");
      return { ok: true, text: "Late." };
    },
  });
  const alone = await run({ providers: [slow("a")], timeoutMs: 20, deadlineMs: 2_000 });
  assert.deepEqual(alone.received, ["a:Late."]);

  // The third shares the failed key, so the second is the last one left.
  const unauthorized: AiOutcome = { ok: false, errorClass: "http_401", retryable: true, status: 401 };
  const last = await run({ providers: [streaming("c1", [], unauthorized, { group: "c" }), slow("a"), streaming("c2", ["no"], undefined, { group: "c" })], timeoutMs: 20, deadlineMs: 2_000 });
  assert.deepEqual(last.received, ["a:Late."]);

  const two = await run({ providers: [slow("a"), streaming("b", ["yes"])], timeoutMs: 20, deadlineMs: 2_000 });
  assert.deepEqual(two.received, ["b:yes"]);
});

test("no provider, and a visitor who already left", async () => {
  assert.equal((await run({ providers: [] })).result.errorClass, "no_provider");
  const { result, received } = await run({ providers: [streaming("a", ["no"])] }, undefined, AbortSignal.abort());
  assert.equal(result.errorClass, "aborted");
  assert.deepEqual(received, []);
});

// ─── Each Provider's own format, with a fake fetch ─────────────────────────────

const sse = (events: unknown[], named = false) =>
  events.map((event) => `${named ? `event: ${(event as { type: string }).type}\n` : ""}data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`).join("");

/** Answers each request with the next reply; a stream is cut into 7-byte parts, so events and characters are split. */
function fakeFetch(...replies: Array<{ status?: number; sse?: string; json?: unknown }>) {
  const urls: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(String(input));
    try {
      bodies.push(JSON.parse(String(init?.body)));
    } catch {
      bodies.push({});
    }
    const reply = replies.shift() ?? assert.fail("one request too many");
    if (reply.sse === undefined) return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200, headers: { "content-type": "application/json" } });
    const bytes = new TextEncoder().encode(reply.sse);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
  return { urls, bodies, fetchImpl };
}

async function streamOnce(provider: AiProvider) {
  const pieces: string[] = [];
  const outcome = await provider.stream!(PROMPT, { maxTokens: 100, onText: (text) => pieces.push(text) });
  return { pieces, outcome };
}

const chatChunk = (delta: object, finish_reason: string | null = null) => ({ id: "x", object: "chat.completion.chunk", created: 1, model: "served", choices: [{ index: 0, delta, finish_reason }] });
const CHAT_END = [chatChunk({}, "stop"), { ...chatChunk({}), choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }, "[DONE]"];
const compatible = (fetchImpl: typeof fetch) => openAiCompatibleProvider({ name: "openai", apiKey: "fake-key", baseUrl: "https://api.example/v1", model: "m", fetch: fetchImpl });

test("OpenAI-compatible: text, use and served model", async () => {
  const { fetchImpl } = fakeFetch({ sse: sse([chatChunk({ role: "assistant", content: "Héllo " }), chatChunk({ content: "there." }), ...CHAT_END]) });
  const { pieces, outcome } = await streamOnce(compatible(fetchImpl));
  assert.equal(pieces.join(""), "Héllo there.");
  assert.deepEqual(outcome, { ok: true, text: "Héllo there.", usage: USAGE, servedModel: "served" });
});

test("OpenAI-compatible: a stopped connection, a cut reply and an HTTP failure are not a success", async () => {
  const broken = await streamOnce(compatible(fakeFetch({ sse: sse([chatChunk({ content: "Half" })]) }).fetchImpl));
  assert.equal(broken.outcome.ok, false);
  const cut = await streamOnce(compatible(fakeFetch({ sse: sse([chatChunk({ content: "Half" }), chatChunk({}, "length"), "[DONE]"]) }).fetchImpl));
  assert.equal(!cut.outcome.ok && cut.outcome.errorClass, "truncated");
  const limited = await streamOnce(compatible(fakeFetch({ status: 429, json: { error: { message: "slow down" } } }).fetchImpl));
  assert.equal(!limited.outcome.ok && limited.outcome.status, 429);
});

test("OpenAI-compatible: a refused streamed request is one request, and the next model takes over", async () => {
  for (const status of [400, 422]) {
    const { fetchImpl, bodies } = fakeFetch({ status, json: { error: { message: "stream_options is not supported" } } });
    let reserved = 0;
    const reserve = async () => {
      reserved += 1;
      return { ok: true as const, settle: async () => {} };
    };
    const { result, received } = await run({ providers: [compatible(fetchImpl), streaming("b", ["yes"])], reserve });
    assert.deepEqual(received, ["b:yes"]);
    assert.equal(result.attempts[0].errorClass, `http_${status}`);
    assert.equal(bodies.length, 1);
    assert.equal(reserved, 2);
  }
});

test("OpenRouter: a paid model stays blocked", async () => {
  const { outcome } = await streamOnce(openRouterProvider({ apiKey: "fake-key", model: "vendor/paid", allowPaidModels: false }));
  assert.equal(!outcome.ok && outcome.errorClass, "paid_model_blocked");
});

const claudeEvents = (stop_reason: string) => [
  { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "served", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello " } },
  { type: "ping" },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "there." } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } },
  { type: "message_stop" },
];

test("Claude: text and use; a refusal is a failure; the request is the one generate() sends, plus stream", async () => {
  const model = "claude-opus-5-6";
  const good = fakeFetch({ sse: sse(claudeEvents("end_turn"), true) });
  const { pieces, outcome } = await streamOnce(anthropicProvider({ apiKey: "fake-key", model, fetchImpl: good.fetchImpl }));
  assert.deepEqual(pieces, ["Hello ", "there."]);
  assert.deepEqual(outcome, { ok: true, text: "Hello there.", usage: USAGE, servedModel: "served" });

  const plain = fakeFetch({ json: { content: [{ type: "text", text: "x" }], stop_reason: "end_turn" } });
  await anthropicProvider({ apiKey: "fake-key", model, fetchImpl: plain.fetchImpl }).generate(PROMPT, { maxTokens: 100 });
  assert.deepEqual(good.bodies[0], { ...plain.bodies[0], stream: true });

  const refused = await streamOnce(anthropicProvider({ apiKey: "fake-key", model, fetchImpl: fakeFetch({ sse: sse(claudeEvents("refusal"), true) }).fetchImpl }));
  assert.equal(!refused.outcome.ok && refused.outcome.errorClass, "refused");
});

const geminiEvent = (text: string, finishReason?: string) => ({
  candidates: [{ content: { parts: [{ text: "hidden", thought: true }, { text }] }, ...(finishReason ? { finishReason } : {}) }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
  modelVersion: "served",
});

test("Gemini: text without its thinking, use, and every way a stream can end badly", async () => {
  const good = fakeFetch({ sse: sse([geminiEvent("Hello "), geminiEvent("there.", "STOP")]) });
  const { pieces, outcome } = await streamOnce(geminiProvider({ apiKey: "fake-key", model: "gemini-x", fetchImpl: good.fetchImpl }));
  assert.match(good.urls[0], /gemini-x:streamGenerateContent\?alt=sse$/);
  assert.deepEqual(pieces, ["Hello ", "there."]);
  assert.deepEqual(outcome, { ok: true, text: "Hello there.", usage: USAGE, servedModel: "served" });

  for (const [events, expected] of [
    [[geminiEvent("Half")], "transport"],
    [[geminiEvent("Half", "SAFETY")], "refused"],
    [[geminiEvent("Half", "MAX_TOKENS")], "truncated"],
    [[geminiEvent("Half"), { error: { code: 503 } }], "http_503"],
  ] as const) {
    const bad = await streamOnce(geminiProvider({ apiKey: "fake-key", model: "gemini-x", fetchImpl: fakeFetch({ sse: sse([...events]) }).fetchImpl }));
    assert.equal(!bad.outcome.ok && bad.outcome.errorClass, expected);
  }
});

test("Vertex: the same stream behind its own sign-in, with its FINISH_REASON_ prefix", async () => {
  const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const { fetchImpl, urls } = fakeFetch({ json: { access_token: "t", expires_in: 3600 } }, { sse: sse([geminiEvent("Hi.", "FINISH_REASON_STOP")]) });
  const { pieces, outcome } = await streamOnce(
    vertexProvider({ clientEmail: "stream-test@example.test", privateKey, tokenUri: "https://oauth2.example/token", project: "p", model: "gemini-x", fetchImpl })
  );
  assert.deepEqual(pieces, ["Hi."]);
  assert.equal(outcome.ok, true);
  assert.match(urls[1], /models\/gemini-x:streamGenerateContent\?alt=sse$/);
});

test("a provider built from the environment keeps its streaming form", () => {
  const env = { GEMINI_API_KEY: "fake-gemini", GROQ_API_KEY: "fake-groq" } as unknown as AiEnv;
  const providers = realProviders(env, "chat");
  assert.ok(providers.length > 0);
  for (const provider of providers) assert.equal(typeof provider.stream, "function", provider.name);
});

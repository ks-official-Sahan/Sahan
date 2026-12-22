import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BUILTIN_ADAPTERS, chainCandidates, checkProvider, providerStatuses, realProviders, resolvedProviders, DEFAULT_ORDER, chainPlan } from "./adapters";
import { builtInModels } from "./catalog";
import { CLAUDE_KEY_PROVIDERS, SUBSCRIPTION_TOKEN_REASON, isClaudeKeyProvider, refusedClaudeKey } from "./claude-keys";
import { resolveChain, type AiConfig } from "./config";
import { applySavedSet, checkCredential, credentialFieldsOf } from "./credentials";
import type { AiEnv } from "./env";
import { parseAiEnv } from "./env";
import type { UsageRow } from "./limits";
import { trainingTerms } from "./policy";
import { createAiHealth, createAiService, type AiProvider } from "./providers";

// Two Claude API keys (ticket #151). Every request is answered by a fake fetch;
// no real provider is called. Keys are obvious fakes.

const FIRST = "sk-ant-api03-fake-first";
const SECOND = "sk-ant-api03-fake-second";
const SUBSCRIPTION = "sk-ant-oat01-fake-subscription";
const PROMPT = { system: "s", user: "u" };

type Reply = { status: number; body: unknown };
const CLAUDE_OK: Reply = { status: 200, body: { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" } };

/** A fake Claude endpoint: the reply depends on the key the request carries. Records every key it saw. */
function fakeClaude(replies: Record<string, Reply>) {
  const keysSeen: string[] = [];
  const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
    const key = new Headers(init?.headers).get("x-api-key") ?? "";
    keysSeen.push(key);
    const reply = replies[key] ?? { status: 500, body: { error: "unexpected key" } };
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { keysSeen, fetchImpl };
}

const never = (async () => {
  throw new Error("no request was expected");
}) as typeof fetch;

const bothKeys = (extra: Record<string, string> = {}) => parseAiEnv({ ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND, AI_ALLOW_PAID: "true", ...extra });

// ─── The pure rule ──────────────────────────────────────────────────────────────

test("a subscription token is refused with the reason, and the reason never echoes it", () => {
  assert.equal(refusedClaudeKey(SUBSCRIPTION), SUBSCRIPTION_TOKEN_REASON);
  assert.equal(SUBSCRIPTION_TOKEN_REASON.includes(SUBSCRIPTION), false);
  assert.match(SUBSCRIPTION_TOKEN_REASON, /Claude Console/);
});

test("the subscription check trims whitespace first, so a leading space does not bypass it", () => {
  assert.equal(refusedClaudeKey(`   ${SUBSCRIPTION}`), SUBSCRIPTION_TOKEN_REASON);
  assert.equal(refusedClaudeKey(`\t${SUBSCRIPTION}\n`), SUBSCRIPTION_TOKEN_REASON);
});

test("API keys, blank and unset values are not refused by the subscription rule", () => {
  assert.equal(refusedClaudeKey(FIRST), null);
  assert.equal(refusedClaudeKey(undefined), null);
  assert.equal(refusedClaudeKey("   "), null);
});

test("the two Claude entries are the only Claude key providers, each with its own variable", () => {
  assert.equal(isClaudeKeyProvider("anthropic"), true);
  assert.equal(isClaudeKeyProvider("anthropic-2"), true);
  assert.equal(isClaudeKeyProvider("openrouter-2"), false);
  assert.deepEqual(CLAUDE_KEY_PROVIDERS, { anthropic: "ANTHROPIC_API_KEY", "anthropic-2": "ANTHROPIC_API_KEY_2" });
});

// ─── Entries and the environment ────────────────────────────────────────────────

test("the second key is a built-in entry right after the first, labelled as a second key", () => {
  const adapter = BUILTIN_ADAPTERS.find((each) => each.id === "anthropic-2");
  assert.equal(adapter?.label, "Claude (second key)");
  assert.equal(DEFAULT_ORDER.indexOf("anthropic-2"), DEFAULT_ORDER.indexOf("anthropic") + 1);
});

test("a second key alone is configured and runs, with its own name and group", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY_2: SECOND, AI_ALLOW_PAID: "true" });
  const [provider] = realProviders(env, "chat");
  assert.equal(provider?.name, "anthropic-2");
  assert.equal(provider?.group, "anthropic-2");
  assert.equal(provider?.model, "claude-haiku-4-5-20251001");
  assert.deepEqual(
    realProviders(parseAiEnv({ ANTHROPIC_API_KEY: FIRST, AI_ALLOW_PAID: "true" }), "chat").map((each) => each.group),
    ["anthropic"],
  );
});

test("a second key is paid like the first: without AI_ALLOW_PAID it is not in the chain", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY_2: SECOND });
  assert.deepEqual(chainPlan(env, "chat").map((adapter) => adapter.id), []);
  assert.equal(providerStatuses(env, "chat").find((each) => each.id === "anthropic-2")?.state, "needs_paid");
});

test("a saved credential for one key never touches the other key or the other variables", () => {
  const env = { ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND } as unknown as AiEnv;
  const second = applySavedSet(env, "anthropic-2", { ANTHROPIC_API_KEY_2: "sk-ant-api03-saved-second" }) as unknown as Record<string, string>;
  assert.equal(second.ANTHROPIC_API_KEY, FIRST);
  assert.equal(second.ANTHROPIC_API_KEY_2, "sk-ant-api03-saved-second");
  const first = applySavedSet(env, "anthropic", { ANTHROPIC_API_KEY: "sk-ant-api03-saved-first" }) as unknown as Record<string, string>;
  assert.equal(first.ANTHROPIC_API_KEY_2, SECOND);
});

test("each key has its own credential: the second key's fields are its own variable only", () => {
  assert.deepEqual(
    credentialFieldsOf("anthropic-2").map(({ name, secret, required, address }) => ({ name, secret, required, address })),
    [{ name: "ANTHROPIC_API_KEY_2", secret: true, required: true, address: false }],
  );
});

test("the subscription token in the environment makes its Claude entry not configured, and it is never sent", async () => {
  for (const variable of ["ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY_2"] as const) {
    const id = variable === "ANTHROPIC_API_KEY" ? "anthropic" : "anthropic-2";
    // Raw value with a leading space: the check trims first.
    const env = { [variable]: `  ${SUBSCRIPTION}`, AI_ALLOW_PAID: "true" } as unknown as AiEnv;
    const adapter = BUILTIN_ADAPTERS.find((each) => each.id === id)!;
    assert.deepEqual(adapter.missing(env), [variable]);
    assert.equal(providerStatuses(env, "chat").find((each) => each.id === id)?.state, "not_configured");
    assert.deepEqual(realProviders(env, "chat").map((each) => each.group), []);
    const result = await checkProvider(env, id, { fetch: never });
    assert.equal(result.errorClass, "not_configured");
  }
});

test("a subscription token in a credential check is not sent and is not checked", async () => {
  const check = await checkCredential("anthropic-2", { ANTHROPIC_API_KEY_2: SUBSCRIPTION }, never);
  assert.equal(check.status, "not_checked");
});

// ─── Failover through the engine, with a fake fetch ───────────────────────────────

const runChat = async (env: AiEnv, replies: Record<string, Reply>, health = createAiHealth(), config: AiConfig = {}) => {
  const fake = fakeClaude(replies);
  const { providers } = resolvedProviders(env, "chat", config, fake.fetchImpl);
  const service = createAiService({ providers: providers as AiProvider[], timeoutMs: 5_000, deadlineMs: 5_000, logger: { warn: () => undefined }, health });
  return { result: await service.generate(PROMPT, { maxTokens: 16 }), keysSeen: fake.keysSeen, health };
};

for (const [label, reply] of [
  ["401", { status: 401, body: { error: { type: "authentication_error" } } }],
  ["403", { status: 403, body: { error: { type: "permission_error" } } }],
  ["429", { status: 429, body: { error: { type: "rate_limit_error" } } }],
  ["a credit error (400)", { status: 400, body: { error: { type: "invalid_request_error", message: "Your credit balance is too low" } } }],
] as const) {
  test(`a ${label} on the first key moves to the second key, which answers`, async () => {
    const { result, keysSeen } = await runChat(bothKeys(), { [FIRST]: reply, [SECOND]: CLAUDE_OK });
    assert.equal(result.ok, true);
    assert.equal(result.provider, "anthropic-2");
    assert.deepEqual(keysSeen, [FIRST, SECOND]);
    assert.deepEqual(result.attempts.map((each) => [each.provider, each.group, each.ok]), [
      ["anthropic", "anthropic", false],
      ["anthropic-2", "anthropic-2", true],
    ]);
  });
}

test("a 401 on the first key cools that key's group only, not the second key", async () => {
  const { health } = await runChat(bothKeys(), { [FIRST]: { status: 401, body: {} }, [SECOND]: CLAUDE_OK });
  assert.equal(health.cooldownUntil.has("group:anthropic"), true);
  assert.equal(health.cooldownUntil.has("group:anthropic-2"), false);
  assert.equal(health.cooldownUntil.has("anthropic-2"), false);
});

test("a rate limit cools the first key's entry only", async () => {
  const { health } = await runChat(bothKeys(), { [FIRST]: { status: 429, body: {} }, [SECOND]: CLAUDE_OK });
  assert.equal(health.cooldownUntil.has("anthropic"), true);
  assert.equal(health.cooldownUntil.has("group:anthropic"), false);
  assert.equal(health.cooldownUntil.has("anthropic-2"), false);
});

test("a second key with no first key answers on its own", async () => {
  const { result, keysSeen } = await runChat(parseAiEnv({ ANTHROPIC_API_KEY_2: SECOND, AI_ALLOW_PAID: "true" }), { [SECOND]: CLAUDE_OK });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "anthropic-2");
  assert.deepEqual(keysSeen, [SECOND]);
});

test("when both keys fail, the chain reports the last failure and tried both", async () => {
  const { result } = await runChat(bothKeys(), { [FIRST]: { status: 401, body: {} }, [SECOND]: { status: 403, body: {} } });
  assert.equal(result.ok, false);
  assert.deepEqual(result.attempts.map((each) => each.provider), ["anthropic", "anthropic-2"]);
});

// ─── Chain rules: paid use, promotion, limits, training, catalogue ─────────────────

const candidatesOf = (env: AiEnv, purpose: "blog" | "chat") => chainCandidates(env, purpose);

test("paid use is per key: a grant for the first key does not grant the second", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND });
  const config: AiConfig = { providers: { anthropic: { paidUse: true } } };
  const { entries, skipped } = resolveChain({ candidates: candidatesOf(env, "chat"), config, paidAllowed: false, purpose: "chat" });
  assert.deepEqual(entries.map((each) => each.group), ["anthropic"]);
  assert.deepEqual(
    skipped.filter((each) => each.provider.startsWith("anthropic")),
    [{ provider: "anthropic-2", model: "claude-haiku-4-5-20251001", reason: "needs_paid_use" }],
  );
});

test("a grant for the second key moves only the second key first for blog, with the granted model", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND });
  const config: AiConfig = { providers: { "anthropic-2": { paidUse: true } } };
  const { entries } = resolveChain({ candidates: candidatesOf(env, "blog"), config, paidAllowed: false, purpose: "blog" });
  assert.equal(entries[0]?.group, "anthropic-2");
  assert.equal(entries[0]?.promoted, true);
  assert.equal(entries[0]?.model, "claude-opus-5-6");
  assert.equal(entries.some((each) => each.group === "anthropic" && each.promoted), false);
});

test("both keys granted: both are promoted for blog, in the order the operator sees", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND });
  const config: AiConfig = { providers: { anthropic: { paidUse: true }, "anthropic-2": { paidUse: true } } };
  const { entries } = resolveChain({ candidates: candidatesOf(env, "blog"), config, paidAllowed: false, purpose: "blog" });
  assert.deepEqual(entries.map((each) => [each.group, each.promoted === true]), [
    ["anthropic", true],
    ["anthropic-2", true],
  ]);
});

test("a limit on the first key skips only the first key's entry", () => {
  const env = parseAiEnv({ ANTHROPIC_API_KEY: FIRST, ANTHROPIC_API_KEY_2: SECOND, AI_ALLOW_PAID: "true" });
  const config: AiConfig = { providers: { anthropic: { paidUse: true }, "anthropic-2": { paidUse: true } }, limits: { providers: { anthropic: { daily: { requests: 1 } } } } };
  const row: UsageRow = { day: "2026-12-22", providerId: "anthropic", model: "claude-haiku-4-5-20251001", requests: 1, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0 };
  const { entries, skipped } = resolveChain({
    candidates: candidatesOf(env, "chat"),
    config,
    paidAllowed: true,
    purpose: "chat",
    usage: { kind: "rows", now: new Date("2026-12-22T10:00:00Z"), rows: [row] },
  });
  assert.deepEqual(entries.map((each) => each.group), ["anthropic-2"]);
  assert.equal(skipped.find((each) => each.provider.startsWith("anthropic"))?.provider, "anthropic");
  assert.equal(skipped.find((each) => each.provider === "anthropic")?.reason, "limit_reached");
});

test("both Claude entries share one training terms record: the same verdict as the first key", () => {
  assert.deepEqual(trainingTerms("anthropic-2"), trainingTerms("anthropic"));
  assert.equal(trainingTerms("anthropic-2").verdict, "no");
});

test("both Claude entries offer the same models, prices and efforts", () => {
  assert.deepEqual(
    builtInModels("anthropic-2").map((model) => [model.id, model.label, model.price, model.efforts]),
    builtInModels("anthropic").map((model) => [model.id, model.label, model.price, model.efforts]),
  );
  assert.ok(builtInModels("anthropic-2").length > 0);
});

// ─── Single key: nothing else changes (golden, captured before ticket #151) ─────────

const golden = JSON.parse(readFileSync(new URL("./claude-keys.golden.json", import.meta.url), "utf8")) as Record<string, unknown> & {
  DEFAULT_ORDER: string[];
};
const withoutSecond = <T extends { id?: string; group?: string; name?: string; provider?: string }>(rows: T[], field: "id" | "group" | "name" | "provider") =>
  rows.filter((row) => row[field] !== "anthropic-2");

for (const key of Object.keys(golden).filter((name) => name !== "DEFAULT_ORDER")) {
  const [configName, purpose] = key.split(".") as [string, "blog" | "chat"];
  const raw: Record<string, Record<string, string>> = {
    claudeOnly: { ANTHROPIC_API_KEY: FIRST },
    claudeAndOthers: { ANTHROPIC_API_KEY: FIRST, GEMINI_API_KEY: "fake-gemini-key", OPENROUTER_API_KEY: "fake-or-key", AI_ALLOW_PAID: "true" },
    paidClaudeAllowed: { ANTHROPIC_API_KEY: FIRST, AI_ALLOW_PAID: "true", ANTHROPIC_MODEL: "claude-sonnet-5-5", BLOG_ANTHROPIC_MODEL: "claude-opus-5-6" },
    none: {},
  };
  test(`with ${configName} and no second key, ${purpose} resolves and reports exactly as before`, () => {
    const env = parseAiEnv(raw[configName]!);
    const want = golden[key] as { statuses: Array<{ id: string }>; plan: Array<{ group: string }>; cands: Array<{ id: string }> };
    const plan = realProviders(env, purpose).map((p) => ({ name: p.name, group: p.group, model: p.model, priority: p.priority ?? null, lastResort: p.lastResort ?? null }));
    assert.deepEqual(plan, (golden[key] as { plan: unknown }).plan);
    const statuses = providerStatuses(env, purpose).filter((each) => each.id !== "anthropic-2");
    assert.deepEqual(statuses, withoutSecond(want.statuses as never, "id"));
    const cands = chainCandidates(env, purpose).filter((each) => each.id !== "anthropic-2");
    assert.deepEqual(cands, withoutSecond(want.cands as never, "id"));
  });
}

test("the default order is today's order with the second key after the first", () => {
  assert.deepEqual(
    golden.DEFAULT_ORDER.flatMap((id) => (id === "anthropic" ? ["anthropic", "anthropic-2"] : [id])),
    DEFAULT_ORDER,
  );
});

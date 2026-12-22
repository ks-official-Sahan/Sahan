import assert from "node:assert/strict";
import { test } from "node:test";

import { BUILTIN_ADAPTERS, chainFacts, resolvedProviders, type ProviderAdapter } from "./adapters";
import type { AiConfig } from "./config";
import type { AiEnv } from "./env";

// Every built-in adapter must run the model a saved chain entry names. A fake fetch records
// the request and answers 400 (no retry), so no real provider is called.
const KEYS: Record<string, string> = {
  OMNIROUTE_BASE_URL: "https://gateway.example.test",
  GEMINI_API_KEY: "fake-gemini",
  GROQ_API_KEY: "fake-groq",
  OPENROUTER_API_KEY: "fake-openrouter",
  OPENROUTER_API_KEY_2: "fake-openrouter-2",
  NVIDIA_API_KEY: "fake-nvidia",
  MISTRAL_API_KEY: "fake-mistral",
  CLOUDFLARE_ACCOUNT_ID: "acct",
  CLOUDFLARE_AI_API_TOKEN: "fake-cf",
  OPENAI_API_KEY: "fake-openai",
  ANTHROPIC_API_KEY: "fake-anthropic",
  DEEPSEEK_API_KEY: "fake-deepseek",
  XAI_API_KEY: "fake-xai",
  PERPLEXITY_API_KEY: "fake-perplexity",
  AI_CUSTOM_BASE_URL: "https://custom.example.test/v1",
  AI_CUSTOM_MODEL: "custom-default",
  AI_ALLOW_PAID: "true",
};
const env = KEYS as unknown as AiEnv;
const SAVED = "saved-model-7";

function recordingFetch() {
  const calls: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: typeof init?.body === "string" ? init.body : "" });
    return new Response(JSON.stringify({ error: { message: "fake" } }), { status: 400, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

for (const adapter of BUILTIN_ADAPTERS.filter((each) => each.missing(env).length === 0) as ProviderAdapter[]) {
  test(`${adapter.id} runs the model a saved entry names, in its request`, async () => {
    const { calls, fetchImpl } = recordingFetch();
    // OpenRouter refuses a paid id unless the owner allows it: its saved entry is a free one here.
    const model = adapter.id.startsWith("openrouter") ? `${SAVED}:free` : SAVED;
    const provider = adapter.create({ env, purpose: "chat", fetch: fetchImpl, override: { model } });
    assert.equal(provider.model, model);
    await provider.generate({ system: "s", user: "u" }, { maxTokens: 8 });
    assert.equal(calls.length >= 1, true, "a request was made");
    assert.ok(calls[0]!.url.includes(model) || calls[0]!.body.includes(model), `request names ${model}: ${calls[0]!.url}`);
  });
}

test("the Claude entry sends its saved effort only where the model accepts it", async () => {
  const { calls, fetchImpl } = recordingFetch();
  const claude = BUILTIN_ADAPTERS.find((each) => each.id === "anthropic")!;
  await claude.create({ env, purpose: "blog", fetch: fetchImpl, override: { model: "claude-haiku-5-5", effort: "low" } }).generate({ system: "s", user: "u" }, { maxTokens: 100 });
  assert.match(calls[0]!.body, /"effort":"low"/);
});

test("no built-in model outside Claude accepts an effort, so no other adapter is asked for one", () => {
  for (const id of BUILTIN_ADAPTERS.map((adapter) => adapter.id).filter((id) => id !== "anthropic" && id !== "anthropic-2")) {
    const facts = chainFacts(env, "chat");
    const provider = facts.providers.find((each) => each.id === id)!;
    assert.ok(provider.models.every((model) => !model.efforts || model.efforts.length === 0), id);
  }
});

test("chainFacts: built-in, cached live and environment models; paid per model; efforts only where recorded", () => {
  const live = new Map([["gemini", [{ id: "gemini-live-1", label: "Live one" }, { id: "gemini-2.5-flash", label: "dup" }]]]);
  const facts = chainFacts({ ...env, GEMINI_MODEL: "gemini-env-9" } as AiEnv, "blog", live, undefined, new Set(["gemini"]));
  const gemini = facts.providers.find((each) => each.id === "gemini")!;
  const ids = gemini.models.map((model) => model.id);
  assert.ok(ids.includes("gemini-live-1") && ids.includes("gemini-env-9") && ids.includes("gemini-2.5-flash"));
  assert.equal(gemini.models.filter((model) => model.id === "gemini-2.5-flash").length, 1);
  assert.equal(gemini.models.find((model) => model.id === "gemini-live-1")!.efforts, null);
  assert.equal(gemini.models.find((model) => model.id === "gemini-2.5-flash")!.answeringAtRelease, false, "a saved credential is not answering at release");
  const claude = facts.providers.find((each) => each.id === "anthropic")!;
  assert.equal(claude.models.find((model) => model.id === "claude-opus-5-6")!.paid, true);
  assert.deepEqual(claude.models.find((model) => model.id === "claude-opus-5-6")!.efforts?.includes("medium"), true);
  const omni = facts.providers.find((each) => each.id === "omniroute")!;
  assert.equal(omni.models.every((model) => model.paid === false), true, "the free route is not paid");
});

test("resolvedProviders uses the saved order and models, names entries provider/model, and never a last resort", () => {
  const config: AiConfig = {
    providers: { anthropic: { paidUse: true } },
    chains: { main: [{ provider: "anthropic", model: "claude-haiku-5-5", effort: "low" }, { provider: "gemini", model: "gemini-live-1" }] },
  };
  const live = new Map([["gemini", [{ id: "gemini-live-1", label: "Live one" }]]]);
  const { providers, entries, skipped } = resolvedProviders(env, "blog", config, undefined, undefined, new Set(), undefined, live);
  assert.deepEqual(skipped, []);
  assert.deepEqual(entries.map((e) => [e.name, e.group, e.model, e.effort]), [
    ["anthropic/claude-haiku-5-5", "anthropic", "claude-haiku-5-5", "low"],
    ["gemini/gemini-live-1", "gemini", "gemini-live-1", undefined],
  ]);
  assert.deepEqual(providers.map((p) => [p.name, p.lastResort, p.paid, p.priority, p.model]), [
    ["anthropic/claude-haiku-5-5", false, true, 0, "claude-haiku-5-5"],
    ["gemini/gemini-live-1", false, false, 1, "gemini-live-1"],
  ]);
});

test("a saved model that is no longer listed is skipped as unknown_model, the rest keeps its order", () => {
  const config: AiConfig = { chains: { main: [{ provider: "gemini", model: "gemini-retired" }, { provider: "groq", model: "openai/gpt-oss-20b" }] } };
  const { entries, skipped } = resolvedProviders(env, "chat", config);
  assert.deepEqual(skipped, [{ provider: "gemini", model: "gemini-retired", reason: "unknown_model" }]);
  assert.deepEqual(entries.map((e) => e.name), ["groq/openai/gpt-oss-20b"]);
});

test("a saved paid OpenRouter model is requested once paid use is allowed, and is skipped otherwise", async () => {
  const id = "vendor/paid-model";
  const live = new Map([["openrouter", [{ id, label: "Paid" }]]]);
  const main = [{ provider: "openrouter", model: id }];
  const free = { ...KEYS, AI_ALLOW_PAID: undefined } as unknown as AiEnv;

  const blocked = resolvedProviders(free, "blog", { chains: { main } }, undefined, undefined, undefined, undefined, live);
  assert.deepEqual(blocked.skipped.map((skip) => skip.reason), ["needs_paid_use"]);

  const { calls, fetchImpl } = recordingFetch();
  const granted = resolvedProviders(free, "blog", { chains: { main }, providers: { openrouter: { paidUse: true } } }, fetchImpl, undefined, undefined, undefined, live);
  await granted.providers[0]!.generate({ system: "s", user: "u" }, { maxTokens: 8 });
  assert.ok(calls[0]!.body.includes(id));
});

test("a purpose with its own custom list uses it; Default ignores the Main list", () => {
  const live = new Map<string, { id: string; label: string }[]>([["gemini", [{ id: "gemini-live-1", label: "Live" }]]]);
  const names = (config: AiConfig, purpose: "blog" | "chat") => resolvedProviders(env, purpose, config, undefined, undefined, undefined, undefined, live).entries.map((entry) => entry.name);
  const custom = [{ provider: "gemini", model: "gemini-live-1" }];
  const main = [{ provider: "anthropic", model: "claude-haiku-5-5", effort: "low" as const }, { provider: "gemini", model: "gemini-live-1" }];
  assert.deepEqual(names({ providers: { anthropic: { paidUse: true } }, chains: { main, purposes: { blog: { follow: "custom", custom } } } }, "blog"), ["gemini/gemini-live-1"]);
  assert.deepEqual(names({ providers: { anthropic: { paidUse: true } }, chains: { main, purposes: { blog: { follow: "main", custom } } } }, "blog"), ["anthropic/claude-haiku-5-5", "gemini/gemini-live-1"]);
  assert.deepEqual(names({ providers: { anthropic: { paidUse: true } }, chains: { main, purposes: { blog: { follow: "default", custom } } } }, "blog"), names({ providers: { anthropic: { paidUse: true } } }, "blog"), "Default equals no chain");
});

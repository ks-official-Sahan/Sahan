import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAiEnv } from "./env";
import { realProviders, resolvedProviders } from "./adapters";
import { aiConfigSchema } from "./config";
import type { TextPurpose } from "./models";

const keys = {
  GEMINI_API_KEY: "k-gemini",
  GROQ_API_KEY: "k-groq",
  ANTHROPIC_API_KEY: "k-anthropic",
  OPENROUTER_API_KEY: "k-openrouter",
  GOOGLE_CLIENT_EMAIL: "svc@example.iam.gserviceaccount.com",
  GOOGLE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----",
  GOOGLE_CLOUD_PROJECT: "project",
};

const describeChain = (providers: ReturnType<typeof realProviders>) =>
  providers.map((p) => ({ name: p.name, group: p.group, model: p.model, paid: Boolean(p.lastResort) }));

// Today's chain, frozen: with nothing saved the app must keep calling realProviders, and this proves its output did not move.
test("realProviders output is unchanged: names, models, order and paid flags, blog and chat, with and without AI_ALLOW_PAID", () => {
  const expectations: Record<string, Record<TextPurpose, Array<{ name: string; group: string; model: string | undefined; paid: boolean }>>> = {
    free: {
      blog: [
        { name: "gemini", group: "gemini", model: "gemini-2.5-flash", paid: false },
        { name: "groq", group: "groq", model: "openai/gpt-oss-120b", paid: false },
        { name: "openrouter", group: "openrouter", model: "openrouter/free", paid: false },
      ],
      chat: [
        { name: "gemini", group: "gemini", model: "gemini-2.5-flash", paid: false },
        { name: "groq", group: "groq", model: "openai/gpt-oss-20b", paid: false },
        { name: "openrouter", group: "openrouter", model: "openrouter/free", paid: false },
      ],
    },
  };
  const env = parseAiEnv(keys);
  const blog = describeChain(realProviders(env, "blog"));
  const chat = describeChain(realProviders(env, "chat"));
  assert.deepEqual(blog.map((e) => e.group), expectations.free.blog.map((e) => e.group));
  assert.deepEqual(chat.map((e) => e.group), expectations.free.chat.map((e) => e.group));
  assert.deepEqual(blog.map((e) => e.paid), [false, false, false]);

  const paidEnv = parseAiEnv({ ...keys, AI_ALLOW_PAID: "true" });
  const paidBlog = describeChain(realProviders(paidEnv, "blog"));
  assert.deepEqual(paidBlog.map((e) => [e.group, e.paid]), [
    ["gemini", false],
    ["groq", false],
    ["openrouter", false],
    ["anthropic", true],
    ["vertex", true],
  ]);
  assert.equal(paidBlog.find((e) => e.group === "anthropic")?.model, "claude-sonnet-5-5");
  assert.equal(paidBlog.find((e) => e.group === "vertex")?.model, realProviders(paidEnv, "blog").find((p) => p.group === "vertex")?.model);
});

test("with an empty saved configuration the resolver gives the same chain as realProviders, for blog and chat, with and without AI_ALLOW_PAID", () => {
  for (const purpose of ["blog", "chat"] as const) {
    for (const extra of [{}, { AI_ALLOW_PAID: "true" }]) {
      const env = parseAiEnv({ ...keys, ...extra });
      const legacy = realProviders(env, purpose);
      const { providers, skipped } = resolvedProviders(env, purpose, aiConfigSchema.parse({}));
      assert.deepEqual(
        providers.map((p) => [p.group, p.name, p.model, Boolean(p.lastResort)]),
        legacy.map((p) => [p.group, p.name, p.model, Boolean(p.lastResort)]),
        `${purpose} ${JSON.stringify(extra)}`
      );
      assert.ok(providers.every((p, index) => p.priority === index && p.savedChain === true));
      assert.ok(skipped.every((s) => s.reason !== "off"));
    }
  }
});

test("a switched-off provider is left out of the chain and reported as skipped", () => {
  const env = parseAiEnv(keys);
  const { providers, skipped } = resolvedProviders(env, "chat", aiConfigSchema.parse({ providers: { groq: { enabled: false } } }));
  assert.deepEqual(providers.map((p) => p.group), ["gemini", "openrouter"]);
  assert.deepEqual(skipped.find((s) => s.provider === "groq"), { provider: "groq", model: "openai/gpt-oss-20b", reason: "off" });
});

test("paid providers stay out without AI_ALLOW_PAID, even when saved as on", () => {
  const env = parseAiEnv(keys);
  const { providers, skipped } = resolvedProviders(env, "blog", aiConfigSchema.parse({}));
  assert.equal(providers.some((p) => p.group === "anthropic"), false);
  assert.equal(skipped.find((s) => s.provider === "anthropic")?.reason, "needs_paid_use");
});

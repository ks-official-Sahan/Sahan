import assert from "node:assert/strict";
import { test } from "node:test";

import { candidatesFromChain, type ChainFacts } from "./chain";
import { resolveChain, type AiConfig } from "./config";
import type { UsageInput } from "./limits";

const model = (id: string, paid: boolean, efforts: ChainFacts["providers"][number]["models"][number]["efforts"] = []) => ({
  id,
  label: id,
  efforts,
  known: true,
  paid,
  answeringAtRelease: !paid,
});

const facts: ChainFacts = {
  paidAllowed: true,
  providers: [
    { id: "gemini", label: "Gemini", missing: [], training: "may", models: [model("g-flash", false)] },
    { id: "anthropic", label: "Claude", missing: [], training: "no", models: [model("opus", true, ["low", "medium", "high", "xhigh", "max"]), model("haiku", true, ["low", "medium", "high", "xhigh", "max"])] },
    { id: "groq", label: "Groq", missing: ["GROQ_API_KEY"], training: "unknown", models: [model("oss", false)] },
    { id: "mistral", label: "Mistral", missing: [], training: "may", models: [model("m", false)] },
    { id: "newbie", label: "New", missing: [], training: "may", models: [{ ...model("n", false), answeringAtRelease: false }] },
  ],
};

const run = (items: Array<{ provider: string; model: string; effort?: "low" | "medium" | "high" | "xhigh" | "max" }>, config: AiConfig = {}, extra: { purpose?: "blog" | "chat"; paidAllowed?: boolean; usage?: UsageInput } = {}) =>
  resolveChain({ candidates: candidatesFromChain(facts, items), config, paidAllowed: extra.paidAllowed ?? true, purpose: extra.purpose ?? "blog", usage: extra.usage });

test("a saved chain keeps its order, paid entries included, and not free-first", () => {
  const { entries, skipped } = run([
    { provider: "anthropic", model: "opus", effort: "medium" },
    { provider: "gemini", model: "g-flash" },
  ]);
  assert.deepEqual(
    entries.map((e) => [e.name, e.group, e.model, e.effort, e.paid]),
    [
      ["anthropic/opus", "anthropic", "opus", "medium", true],
      ["gemini/g-flash", "gemini", "g-flash", undefined, false],
    ]
  );
  assert.deepEqual(skipped, []);
  assert.equal(entries.some((e) => "promoted" in e), false);
});

test("a granted Claude keeps the saved model and effort in a saved chain (no promotion, no default swap)", () => {
  const config: AiConfig = { providers: { anthropic: { paidUse: true } } };
  const { entries } = run([{ provider: "gemini", model: "g-flash" }, { provider: "anthropic", model: "haiku", effort: "low" }], config);
  assert.deepEqual(entries.map((e) => [e.name, e.model, e.effort]), [["gemini/g-flash", "g-flash", undefined], ["anthropic/haiku", "haiku", "low"]]);
});

test("every skip reason is given with a saved chain, each entry once", () => {
  const config: AiConfig = { providers: { gemini: { enabled: false } } };
  const { skipped } = resolveChain({
    candidates: [
      ...candidatesFromChain(facts, [{ provider: "gemini", model: "g-flash" }]), // off
      ...candidatesFromChain(facts, [{ provider: "groq", model: "oss" }]), // not_configured
      ...candidatesFromChain(facts, [{ provider: "mistral", model: "gone" }]), // unknown_model
      ...candidatesFromChain(facts, [{ provider: "anthropic", model: "opus" }]), // needs_paid_use
    ],
    config,
    paidAllowed: false,
    purpose: "blog",
  });
  assert.deepEqual(skipped.map((s) => [s.provider, s.reason]), [
    ["gemini", "off"],
    ["groq", "not_configured"],
    ["mistral", "unknown_model"],
    ["anthropic", "needs_paid_use"],
  ]);
});

test("needs_paid_use clears once a developer grants paid use; a paid model is refused without the environment's allowance either", () => {
  assert.equal(run([{ provider: "anthropic", model: "opus" }], { providers: { anthropic: { paidUse: true } } }).entries.length, 1);
  assert.equal(run([{ provider: "anthropic", model: "opus" }], {}, { paidAllowed: false }).skipped[0]!.reason, "needs_paid_use");
});

test("trains_on_prompts applies to chat only, and only where the provider may train and no decision is saved", () => {
  const chat = run([{ provider: "newbie", model: "n" }], {}, { purpose: "chat" });
  assert.equal(chat.skipped[0]!.reason, "trains_on_prompts");
  const blog = run([{ provider: "newbie", model: "n" }], {}, { purpose: "blog" });
  assert.equal(blog.entries.length, 1);
  const decided = run([{ provider: "newbie", model: "n" }], { providers: { newbie: { promptTraining: true } } }, { purpose: "chat" });
  assert.equal(decided.entries.length, 1);
});

test("limit_reached is given with its sentence and keeps the rest of the order", () => {
  const usage: UsageInput = {
    kind: "rows",
    now: new Date("2026-12-22T10:00:00Z"),
    rows: [{ day: "2026-12-22", providerId: "gemini", model: "", requests: 5, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0 }],
  };
  const config: AiConfig = { limits: { providers: { gemini: { daily: { requests: 5 } } } } };
  const result = run([{ provider: "gemini", model: "g-flash" }, { provider: "mistral", model: "m" }], config, { usage, purpose: "blog" });
  assert.equal(result.skipped[0]!.reason, "limit_reached");
  assert.ok(result.skipped[0]!.detail);
  assert.deepEqual(result.entries.map((e) => e.name), ["mistral/m"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { candidatesFromChain, checkChainItems, sameChain, startingPaid, type ChainFacts } from "./chain";

const facts: ChainFacts = {
  paidAllowed: true,
  providers: [
    {
      id: "gemini",
      label: "Gemini",
      missing: [],
      training: "may",
      models: [
        { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", efforts: [], known: true, paid: false, answeringAtRelease: true },
        { id: "gemini-live", label: "Gemini live", efforts: null, known: true, paid: false, answeringAtRelease: true },
      ],
    },
    {
      id: "anthropic",
      label: "Claude",
      missing: [],
      training: "no",
      models: [
        { id: "claude-opus-5-6", label: "Claude Opus 5.6", efforts: ["low", "medium", "high", "xhigh", "max"], known: true, paid: true, answeringAtRelease: false },
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", efforts: ["low", "medium", "high", "xhigh", "max"], known: true, paid: true, answeringAtRelease: false },
      ],
    },
    { id: "groq", label: "Groq", missing: ["GROQ_API_KEY"], models: [{ id: "openai/gpt-oss-20b", label: "gpt-oss", efforts: null, known: true, paid: false, answeringAtRelease: false }] },
  ],
};

test("checkChainItems accepts a valid list and keeps the order", () => {
  const result = checkChainItems([{ provider: "anthropic", model: "claude-opus-5-6", effort: "medium" }, { provider: "gemini", model: "gemini-2.5-flash" }], facts);
  assert.deepEqual(result, {
    ok: true,
    items: [{ provider: "anthropic", model: "claude-opus-5-6", effort: "medium" }, { provider: "gemini", model: "gemini-2.5-flash" }],
  });
});

test("checkChainItems refuses an empty, too long, or non-list value", () => {
  assert.deepEqual(checkChainItems([], facts), { ok: false, error: "invalid" });
  assert.deepEqual(checkChainItems("nope", facts), { ok: false, error: "invalid" });
  const long = Array.from({ length: 41 }, (_, i) => ({ provider: "gemini", model: `m${i}` }));
  assert.deepEqual(checkChainItems(long, facts), { ok: false, error: "too_long" });
});

test("checkChainItems refuses an unsafe model id, an unknown provider, an unknown model, a duplicate", () => {
  assert.deepEqual(checkChainItems([{ provider: "gemini", model: "__proto__" }], facts), { ok: false, error: "invalid" });
  assert.deepEqual(checkChainItems([{ provider: "nope", model: "x" }], facts), { ok: false, error: "unknown_provider" });
  assert.deepEqual(checkChainItems([{ provider: "gemini", model: "gemini-9" }], facts), { ok: false, error: "unknown_model" });
  assert.deepEqual(checkChainItems([{ provider: "gemini", model: "gemini-2.5-flash" }, { provider: "gemini", model: "gemini-2.5-flash" }], facts), { ok: false, error: "duplicate" });
});

test("one provider may appear with several models", () => {
  const result = checkChainItems([{ provider: "gemini", model: "gemini-2.5-flash" }, { provider: "gemini", model: "gemini-live" }], facts);
  assert.equal(result.ok, true);
});

test("an effort is refused for a model that does not accept it, and for a model with unknown efforts", () => {
  assert.deepEqual(checkChainItems([{ provider: "gemini", model: "gemini-2.5-flash", effort: "low" }], facts), { ok: false, error: "effort_not_accepted" });
  assert.deepEqual(checkChainItems([{ provider: "gemini", model: "gemini-live", effort: "low" }], facts), { ok: false, error: "effort_not_accepted" });
  assert.equal(checkChainItems([{ provider: "anthropic", model: "claude-haiku-5-5", effort: "max" }], facts).ok, true);
});

test("candidatesFromChain names each entry provider/model and keeps the saved order", () => {
  const items = [{ provider: "anthropic", model: "claude-opus-5-6", effort: "medium" as const }, { provider: "gemini", model: "gemini-2.5-flash" }, { provider: "groq", model: "openai/gpt-oss-20b" }];
  const candidates = candidatesFromChain(facts, items);
  assert.deepEqual(
    candidates.map((c) => [c.name, c.id, c.paid, c.effort, c.missing.length, c.modelKnown, c.fromChain]),
    [
      ["anthropic/claude-opus-5-6", "anthropic", true, "medium", 0, true, true],
      ["gemini/gemini-2.5-flash", "gemini", false, undefined, 0, true, true],
      ["groq/openai/gpt-oss-20b", "groq", false, undefined, 1, true, true],
    ]
  );
});

test("candidatesFromChain drops an effort the model does not accept and marks a saved model that is no longer known", () => {
  const [c] = candidatesFromChain(facts, [{ provider: "gemini", model: "gemini-2.5-flash", effort: "high" }]);
  assert.equal(c!.effort, undefined);
  const [gone] = candidatesFromChain(facts, [{ provider: "gemini", model: "retired-model" }]);
  assert.equal(gone!.modelKnown, false);
  const [unlisted] = candidatesFromChain(facts, [{ provider: "removed", model: "x" }]);
  assert.deepEqual(unlisted!.missing, ["provider"]);
});

test("sameChain compares order, models and efforts; null means no saved chain", () => {
  const a = [{ provider: "gemini", model: "gemini-2.5-flash" }, { provider: "anthropic", model: "claude-opus-5-6", effort: "low" as const }];
  assert.equal(sameChain(a, structuredClone(a)), true);
  assert.equal(sameChain(a, [...a].reverse()), false);
  assert.equal(sameChain(a, [a[0]!, { ...a[1]!, effort: "high" }]), false);
  assert.equal(sameChain(null, null), true);
  assert.equal(sameChain(null, a), false);
});

test("startingPaid lists paid entries that are not running yet, once each, sorted", () => {
  const running = [{ group: "gemini", model: "gemini-2.5-flash" }];
  const after = [
    { group: "anthropic", model: "claude-opus-5-6", name: "anthropic/claude-opus-5-6", paid: true },
    { group: "gemini", model: "gemini-2.5-flash", name: "gemini/gemini-2.5-flash", paid: false },
    { group: "anthropic", model: "claude-opus-5-6", name: "anthropic/claude-opus-5-6", paid: true },
    { group: "vertex", model: "v", name: "vertex/v", paid: true },
  ];
  assert.deepEqual(startingPaid(running, after), ["anthropic/claude-opus-5-6", "vertex/v"]);
  assert.deepEqual(startingPaid(after, after), []);
});

test("chainFor: custom when the purpose follows custom and has one, else Main, else Default", async () => {
  const { chainFor } = await import("./chain");
  const main = [{ provider: "gemini", model: "gemini-2.5-flash" }];
  const custom = [{ provider: "anthropic", model: "claude-opus-5-6", effort: "low" as const }];
  assert.deepEqual(chainFor({ main, purposes: { blog: { follow: "custom", custom } } }, "blog"), { source: "custom", items: custom });
  assert.deepEqual(chainFor({ main, purposes: { blog: { follow: "main", custom } } }, "blog"), { source: "main", items: main }, "switching back keeps custom, uses Main");
  assert.deepEqual(chainFor({ main, purposes: { blog: { follow: "default", custom } } }, "blog"), { source: "default", items: null });
  assert.deepEqual(chainFor({ main }, "chat"), { source: "main", items: main }, "nothing chosen follows a saved Main");
  assert.deepEqual(chainFor({}, "chat"), { source: "default", items: null }, "nothing saved is Default");
  assert.deepEqual(chainFor(undefined, "blog"), { source: "default", items: null });
  assert.deepEqual(chainFor({ purposes: { chat: { follow: "custom" } } }, "chat"), { source: "default", items: null }, "custom with no list falls back");
});

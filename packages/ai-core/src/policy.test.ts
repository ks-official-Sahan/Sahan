import assert from "node:assert/strict";
import { test } from "node:test";

import { CLAUDE_DEFAULTS, paidFor, trainingGate, trainingTerms } from "./policy";

test("paid use: a saved value wins, no saved value follows the environment", () => {
  assert.equal(paidFor(undefined, "anthropic", true), true);
  assert.equal(paidFor({}, "anthropic", false), false);
  assert.equal(paidFor({ providers: { anthropic: { enabled: true } } }, "anthropic", false), false);
  assert.equal(paidFor({ providers: { anthropic: { paidUse: true } } }, "anthropic", false), true);
  assert.equal(paidFor({ providers: { anthropic: { paidUse: false } } }, "anthropic", true), false);
});

test("training gate: terms that say no need no permission", () => {
  assert.equal(trainingGate({ verdict: "no", decision: undefined, answeringAtRelease: false }), "ok");
  assert.equal(trainingGate({ verdict: "no", decision: false, answeringAtRelease: false }), "blocked");
});

test("training gate: a developer's decision wins", () => {
  assert.equal(trainingGate({ verdict: "may", decision: true, answeringAtRelease: false }), "ok");
  assert.equal(trainingGate({ verdict: "unknown", decision: false, answeringAtRelease: true }), "blocked");
});

test("training gate: already answering providers warn; later ones start blocked; unknown is gated like may", () => {
  assert.equal(trainingGate({ verdict: "may", decision: undefined, answeringAtRelease: true }), "warning");
  assert.equal(trainingGate({ verdict: "unknown", decision: undefined, answeringAtRelease: true }), "warning");
  assert.equal(trainingGate({ verdict: "unknown", decision: undefined, answeringAtRelease: false }), "blocked");
});

test("every provider has recorded terms; an unknown id is unknown, never no", () => {
  assert.equal(trainingTerms("openrouter").verdict, "may");
  assert.equal(trainingTerms("cloudflare").verdict, "no");
  assert.equal(trainingTerms("anthropic").verdict, "no");
  assert.equal(trainingTerms("openai").verdict, "no");
  assert.equal(trainingTerms("some-future-provider").verdict, "unknown");
  assert.match(trainingTerms("cloudflare").url ?? "", /^https:\/\//);
});

test("Claude defaults are the ones the spec names", () => {
  assert.deepEqual(CLAUDE_DEFAULTS.blog, { model: "claude-opus-5-6", effort: "medium" });
  assert.deepEqual(CLAUDE_DEFAULTS.chat, { model: "claude-haiku-5-5", effort: "low" });
});

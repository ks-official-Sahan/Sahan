import assert from "node:assert/strict";
import { test } from "node:test";

import { createAiService, type AiOutcome, type AiProvider } from "./providers";

const ok = (text: string): AiOutcome => ({ ok: true, text });
const later = (ms: number, outcome: AiOutcome) => new Promise<AiOutcome>((resolve) => setTimeout(() => resolve(outcome), ms));
const silent = { warn: () => undefined };
const prompt = { system: "s", user: "u" };

function saved(name: string, priority: number, paid: boolean, run: () => Promise<AiOutcome>): AiProvider & { calls: number } {
  const provider = {
    name,
    group: name.split("/")[0],
    priority,
    paid,
    lastResort: false,
    savedChain: true,
    calls: 0,
    generate: async () => {
      provider.calls++;
      return run();
    },
  };
  return provider;
}

test("a saved chain runs its paid entry first when that is its place, not last", async () => {
  const paid = saved("anthropic/opus", 0, true, () => later(1, ok("paid")));
  const free = saved("gemini/flash", 1, false, () => later(1, ok("free")));
  const result = await createAiService({ providers: [free, paid], logger: silent }).generate(prompt);
  assert.equal(result.ok && result.text, "paid");
  assert.equal(free.calls, 0);
});

test("hedging never starts a paid saved entry while a free one is still running", async () => {
  const free = saved("gemini/flash", 0, false, () => later(40, ok("free")));
  const paid = saved("anthropic/opus", 1, true, () => later(1, ok("paid")));
  const result = await createAiService({ providers: [free, paid], hedgeAfterMs: 5, logger: silent }).generate(prompt);
  assert.equal(result.ok && result.text, "free");
  assert.equal(paid.calls, 0);
});

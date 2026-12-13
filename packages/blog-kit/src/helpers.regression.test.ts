import assert from "node:assert/strict";
import { test } from "node:test";

import { generateFullPost } from "./helpers";
import type { AiOutcome, AiProvider } from "@sahan-sac/ai-core/providers";

// Regression 270a555: the full-post token budget was one fixed 2800 for every length, truncating long posts.
test("generateFullPost sizes maxTokens by requested length", async () => {
  const seen: Array<number | undefined> = [];
  const outcome: AiOutcome = { ok: false, errorClass: "transport", retryable: false };
  const provider: AiProvider = {
    name: "fake",
    generate: async (_prompt, options) => {
      seen.push(options?.maxTokens);
      return outcome;
    },
  };
  for (const length of ["short", "medium", "long"] as const) {
    await generateFullPost({ prompt: "x", tone: "professional", length }, { providers: [provider] });
  }
  assert.deepEqual(seen, [1800, 2800, 4000]);
});

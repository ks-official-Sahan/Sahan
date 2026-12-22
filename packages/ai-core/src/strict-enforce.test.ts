import assert from "node:assert/strict";
import { test } from "node:test";

import { checkProvider } from "./adapters";
import { generateImage } from "./image";
import { createAiService, type AiProvider, type AiReserveCall } from "./providers";
import type { AiEnv } from "./env";
import type { ModelPrompt } from "./guard";

// A strict limit that the caller did not wire is never silently skipped (ticket #152): with no
// reserve port, a flagged provider is refused before it is called. Images and live tests reserve too.

const PROMPT: ModelPrompt = { system: "sys", user: "user" };

function provider(name: string, calls: string[], extra: Partial<AiProvider> = {}): AiProvider {
  return {
    name,
    generate: async () => {
      calls.push(name);
      return { ok: true, text: "answer" };
    },
    ...extra,
  };
}

test("a flagged provider with no reserve port is refused and never called; the chain moves on", async () => {
  const calls: string[] = [];
  const service = createAiService({ providers: [provider("gemini", calls, { strictLimit: true }), provider("openrouter", calls)] });
  const result = await service.generate(PROMPT);
  assert.deepEqual(calls, ["openrouter"]);
  assert.equal(result.attempts[0].errorClass, "limit_reached");
});

test("a flagged provider with a granted reservation is called", async () => {
  const calls: string[] = [];
  const seen: AiReserveCall[] = [];
  const service = createAiService({
    providers: [provider("gemini", calls, { strictLimit: true })],
    reserve: async (call) => {
      seen.push(call);
      return { ok: true, settle: async () => {} };
    },
  });
  await service.generate(PROMPT);
  assert.deepEqual(calls, ["gemini"]);
  assert.equal(seen.length, 1);
});

test("an image reserves one request before the provider is called, and is refused without a port when flagged", async () => {
  const fetched: string[] = [];
  const fetchImpl = (async (url: string) => {
    fetched.push(String(url));
    throw new Error("network");
  }) as unknown as typeof fetch;
  const config = { nvidia: { apiKey: "k", model: "flux", strictLimit: true as const } };
  const withoutPort = await generateImage("a cat", config, { fetchImpl });
  assert.equal(withoutPort.ok, false);
  assert.match(withoutPort.error, /strict limit/);
  assert.deepEqual(fetched, []);

  const seen: AiReserveCall[] = [];
  const refused = await generateImage("a cat", config, {
    fetchImpl,
    reserve: async (call) => {
      seen.push(call);
      return { ok: false };
    },
  });
  assert.equal(refused.ok, false);
  assert.deepEqual(fetched, []);
  assert.equal(seen[0].provider, "nvidia");
  assert.equal(seen[0].model, "flux");
  assert.equal(seen[0].image, true);
});

test("an image that is granted goes on to the provider", async () => {
  const fetched: string[] = [];
  const fetchImpl = (async (url: string) => {
    fetched.push(String(url));
    throw new Error("network");
  }) as unknown as typeof fetch;
  await generateImage("a cat", { nvidia: { apiKey: "k", model: "flux" } }, { fetchImpl, reserve: async () => ({ ok: true, settle: async () => {} }) });
  assert.equal(fetched.length, 1);
});

test("a live test refused by a reserve port sends nothing and reports limit_reached", async () => {
  let fetches = 0;
  const env = { NVIDIA_API_KEY: "fake" } as unknown as AiEnv;
  const result = await checkProvider(env, "nvidia", {
    fetch: (async () => {
      fetches += 1;
      return new Response("{}");
    }) as unknown as typeof fetch,
    reserve: async () => ({ ok: false }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.errorClass, "limit_reached");
  assert.equal(fetches, 0);
});

test("a live test on a flagged provider with no port is refused without a call", async () => {
  let fetches = 0;
  const env = { NVIDIA_API_KEY: "fake" } as unknown as AiEnv;
  const result = await checkProvider(env, "nvidia", {
    fetch: (async () => {
      fetches += 1;
      return new Response("{}");
    }) as unknown as typeof fetch,
    strictLimited: true,
  });
  assert.equal(result.errorClass, "limit_reached");
  assert.equal(fetches, 0);
});

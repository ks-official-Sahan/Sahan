import { test } from "node:test";
import assert from "node:assert/strict";

import { BUILTIN_ADAPTERS } from "./adapters";
import { CREDENTIAL_SPECS, applySavedSet, checkCredential, credentialFieldsOf, normalizePrivateKey, SEARCH_PROVIDER_IDS } from "./credentials";

test("every provider with fields is a built-in adapter or a search provider", () => {
  const known = new Set([...BUILTIN_ADAPTERS.map((adapter) => adapter.id), ...SEARCH_PROVIDER_IDS]);
  for (const id of Object.keys(CREDENTIAL_SPECS)) assert.ok(known.has(id), `unknown provider ${id}`);
  assert.deepEqual([...SEARCH_PROVIDER_IDS], ["voyage"]);
});

test("Voyage has one secret field and is not a chat adapter", () => {
  assert.deepEqual(
    credentialFieldsOf("voyage").map((field) => [field.name, field.secret, field.required]),
    [["VOYAGE_API_KEY", true, true]],
  );
  assert.equal(BUILTIN_ADAPTERS.some((adapter) => adapter.id === "voyage"), false);
});

test("Vertex declares its four fields, the token address among them", () => {
  const fields = credentialFieldsOf("vertex");
  assert.deepEqual(
    fields.map((field) => [field.name, field.secret, field.address]),
    [
      ["GOOGLE_CLIENT_EMAIL", false, false],
      ["GOOGLE_PRIVATE_KEY", true, false],
      ["GOOGLE_CLOUD_PROJECT", false, false],
      ["GOOGLE_TOKEN_URI", false, true],
    ],
  );
});

test("a saved set replaces the environment's fields completely, never mixing them", () => {
  const env = { ANTHROPIC_API_KEY: "env-key", ANTHROPIC_BASE_URL: "https://env.example.com", OPENAI_API_KEY: "other" } as Record<string, string | undefined>;
  const next = applySavedSet(env, "anthropic", { ANTHROPIC_API_KEY: "saved-key" });
  assert.equal(next.ANTHROPIC_API_KEY, "saved-key");
  assert.equal(next.ANTHROPIC_BASE_URL, undefined, "the environment's address must not survive a saved set");
  assert.equal(next.OPENAI_API_KEY, "other", "other providers keep the environment");
  assert.equal(env.ANTHROPIC_API_KEY, "env-key", "the input is not mutated");
});

test("the private key accepts written \\n and keeps real line breaks", () => {
  assert.equal(normalizePrivateKey("-----BEGIN-----\\nabc\\n-----END-----"), "-----BEGIN-----\nabc\n-----END-----");
  assert.equal(normalizePrivateKey("line1\nline2\n"), "line1\nline2");
});

const ok = (status = 200) => async () => new Response("{}", { status });

test("the key check uses the documented models list with the key in a header, and a short timeout signal", async () => {
  let seen: { url: string; headers: Headers; signal: AbortSignal | null | undefined } | null = null;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, headers: new Headers(init.headers), signal: init.signal };
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const result = await checkCredential("anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111" }, fetchImpl);
  assert.deepEqual(result, { status: "ok", reason: "ok" });
  assert.equal(seen!.url, "https://api.anthropic.com/v1/models");
  assert.equal(seen!.headers.get("x-api-key"), "sk-fake-AAAA1111");
  assert.ok(seen!.signal, "a timeout signal is attached");
});

test("a refused key is a failed check with the status class only", async () => {
  assert.deepEqual(await checkCredential("openai", { OPENAI_API_KEY: "sk-fake" }, ok(401)), { status: "failed", reason: "http_401" });
});

test("a network error is a failed check with no message text", async () => {
  const boom = (async () => {
    throw new Error("connect ECONNREFUSED secret-ish-text");
  }) as unknown as typeof fetch;
  assert.deepEqual(await checkCredential("groq", { GROQ_API_KEY: "gsk-fake" }, boom), { status: "failed", reason: "network" });
});

test("a redirect is a failed check, never followed", async () => {
  const redirect = (async (_url: string, init: RequestInit) => {
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 302, headers: { location: "https://evil.example.com/" } });
  }) as typeof fetch;
  assert.deepEqual(await checkCredential("mistral", { MISTRAL_API_KEY: "m-fake" }, redirect), { status: "failed", reason: "http_302" });
});

test("providers with no documented free check are not checked and send nothing", async () => {
  const never = (async () => {
    throw new Error("must not be called");
  }) as unknown as typeof fetch;
  assert.deepEqual(await checkCredential("voyage", { VOYAGE_API_KEY: "pa-fake" }, never), { status: "not_checked", reason: "not_checked" });
  assert.deepEqual(await checkCredential("perplexity", { PERPLEXITY_API_KEY: "pplx-fake" }, never), { status: "not_checked", reason: "not_checked" });
  // NVIDIA's model list answers 200 to any key, so a check there would prove nothing.
  assert.deepEqual(await checkCredential("nvidia", { NVIDIA_API_KEY: "nvapi-fake" }, never), { status: "not_checked", reason: "not_checked" });
});

test("a set with an address is not checked, so the key never goes to an address from elsewhere", async () => {
  const never = (async () => {
    throw new Error("must not be called");
  }) as unknown as typeof fetch;
  assert.deepEqual(await checkCredential("anthropic", { ANTHROPIC_API_KEY: "sk-fake", ANTHROPIC_BASE_URL: "https://gw.example.com" }, never), {
    status: "not_checked",
    reason: "not_checked",
  });
});

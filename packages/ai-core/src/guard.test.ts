import assert from "node:assert/strict";
import test from "node:test";

import { DATA_START, findSecrets, looksLikeLeak } from "./guard";

// Made-up values in each provider's shape. Joined at runtime so secret scanners stay quiet.
const run = (length: number) => "a1B2c3D4e5".repeat(Math.ceil(length / 10)).slice(0, length);
const FAKE_SECRETS: Record<string, string> = {
  "OpenAI (old)": ["sk", run(40)].join("-"),
  "OpenAI project": ["sk", "proj", run(40)].join("-"),
  Anthropic: ["sk", "ant", "api03", run(40)].join("-"),
  OpenRouter: ["sk", "or", "v1", run(40)].join("-"),
  Google: "AIza" + run(35),
  Groq: ["gsk", run(40)].join("_"),
  NVIDIA: ["nvapi", run(40)].join("-"),
  xAI: ["xai", run(40)].join("-"),
  Perplexity: ["pplx", run(40)].join("-"),
  "GitHub classic": ["ghp", run(36)].join("_"),
  "GitHub app": ["ghs", run(36)].join("_"),
  "GitHub fine-grained": ["github", "pat", run(22), run(40)].join("_"),
  npm: ["npm", run(36)].join("_"),
  Resend: ["re", run(8), run(24)].join("_"),
  Brevo: ["xkeysib", run(40)].join("-"),
  AWS: "AKIA" + "ABCDEFGH23456789",
  "Stripe live": ["sk", "live", run(24)].join("_"),
  "private key": ["-----BEGIN", "PRIVATE KEY-----"].join(" ") + "\n" + run(64),
  "encrypted private key with headers": ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ") + `\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,${run(32)}\n\n${run(64)}`,
  "private key wrapped at 32": ["-----BEGIN", "PRIVATE KEY-----"].join(" ") + `\n${run(32)}\n${run(32)}`,
  "private key with escaped line breaks": ["-----BEGIN", "PRIVATE KEY-----"].join(" ") + `\\n${run(32)}\\n${run(32)}`,
  "key with a placeholder word added": ["gsk", run(40), "your", "key"].join("_"),
};

for (const [name, secret] of Object.entries(FAKE_SECRETS)) {
  test(`looksLikeLeak flags a key shaped like ${name}`, () => {
    assert.equal(looksLikeLeak(`Sure, it is ${secret}.`), true);
  });
}

test("looksLikeLeak flags an echoed data marker", () => {
  assert.equal(looksLikeLeak(`text ${DATA_START} text`), true);
});

test("looksLikeLeak finds a key that follows a placeholder", () => {
  assert.equal(looksLikeLeak(`Replace gsk_your_groq_api_key_here with ${FAKE_SECRETS.Groq}`), true);
});

test("looksLikeLeak lets ordinary technical writing through", () => {
  for (const text of [
    "Set ANTHROPIC_API_KEY=sk-ant-your-api-key-here in your env file.",
    ["OPENAI_API_KEY=sk", "proj", "your-openai-api-key-here"].join("-"),
    ["sk", "ant", "api03", "your-anthropic-api-key-here"].join("-"),
    "GROQ_API_KEY=gsk_your_groq_api_key_here",
    "Use sk-proj-... or ghp_xxx as a placeholder.",
    "Run npm_config_registry=https://registry.npmjs.org npm install.",
    "The re_render_count variable and the sk-learn package.",
    "postgres://user:password@localhost:5432/app",
    "A PEM file starts with -----BEGIN PRIVATE KEY----- and then the key.",
    `-----BEGIN PRIVATE KEY-----${"\n".repeat(60)}`,
    `-----BEGIN PRIVATE KEY-----${"\\n".repeat(60)}`,
    `-----BEGIN PRIVATE KEY-----\nabc${"\n".repeat(60)}`,
    "Contact: https://sahansachintha.com/contact",
  ]) {
    assert.equal(looksLikeLeak(text), false, text);
  }
});

test("looksLikeLeak stays fast on text that imitates private-key header lines", () => {
  const start = performance.now();
  assert.equal(looksLikeLeak(`-----BEGIN PRIVATE KEY-----\n${"a:x ".repeat(5000)}${"!".repeat(80)}`), false);
  assert.equal(looksLikeLeak(`-----BEGIN PRIVATE KEY-----\n${"a\n \n".repeat(39)}${"\n \t".repeat(20000)}!`), false);
  assert.ok(performance.now() - start < 1000);
});

test("findSecrets returns each real key and skips placeholders", () => {
  assert.deepEqual(findSecrets(`Replace gsk_your_groq_api_key_here with ${FAKE_SECRETS.Groq}`), [FAKE_SECRETS.Groq]);
  assert.deepEqual(findSecrets("Nothing here."), []);
});

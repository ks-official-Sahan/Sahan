import assert from "node:assert/strict";
import test from "node:test";

import { DATA_START, looksLikeLeak } from "./guard";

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
};

for (const [name, secret] of Object.entries(FAKE_SECRETS)) {
  test(`looksLikeLeak flags a key shaped like ${name}`, () => {
    assert.equal(looksLikeLeak(`Sure, it is ${secret}.`), true);
  });
}

test("looksLikeLeak flags an echoed data marker", () => {
  assert.equal(looksLikeLeak(`text ${DATA_START} text`), true);
});

test("looksLikeLeak lets ordinary technical writing through", () => {
  for (const text of [
    "Set ANTHROPIC_API_KEY=sk-ant-your-api-key-here in your env file.",
    "Use sk-proj-... or ghp_xxx as a placeholder.",
    "Run npm_config_registry=https://registry.npmjs.org npm install.",
    "The re_render_count variable and the sk-learn package.",
    "postgres://user:password@localhost:5432/app",
    "A PEM file starts with -----BEGIN PRIVATE KEY----- and then the key.",
    "Contact: https://sahansachintha.com/contact",
  ]) {
    assert.equal(looksLikeLeak(text), false, text);
  }
});

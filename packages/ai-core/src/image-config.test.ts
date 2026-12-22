import assert from "node:assert/strict";
import { test } from "node:test";

import { aiConfigSchema } from "./config";
import { parseAiEnv } from "./env";
import { imageConfigFromEnv } from "./image";

const env = parseAiEnv({ NVIDIA_API_KEY: "k-nvidia", GEMINI_API_KEY: "k-gemini", AI_ALLOW_PAID: "true" });

test("image providers follow the saved switches: a switched-off one is not used", () => {
  const config = imageConfigFromEnv(env, aiConfigSchema.parse({ providers: { nvidia: { enabled: false } } }));
  assert.deepEqual(Object.keys(config ?? {}), ["gemini"]);
});

test("with every image provider off there is no image configuration", () => {
  const config = imageConfigFromEnv(env, aiConfigSchema.parse({ providers: { nvidia: { enabled: false }, gemini: { enabled: false } } }));
  assert.equal(config, null);
});

test("without a saved configuration the result is unchanged", () => {
  assert.deepEqual(Object.keys(imageConfigFromEnv(env) ?? {}).sort(), ["gemini", "nvidia"]);
});

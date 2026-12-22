import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blogAiEnabled,
  blogAiImagesEnabled,
  blogSwitchOn,
  chatbotEnabled,
  chatbotSwitchOn,
  retiredSwitchVariables,
  textAiConfigured,
} from "./availability";
import { parseAiEnv } from "./env";

const vertex = {
  GOOGLE_CLIENT_EMAIL: "svc@example.iam.gserviceaccount.com",
  GOOGLE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----",
  GOOGLE_CLOUD_PROJECT: "project",
};

test("blog AI is off by default, even with a provider key", () => {
  assert.equal(blogAiEnabled(parseAiEnv({ GEMINI_API_KEY: "key" })), false);
});

test("blog AI needs ENABLE_BLOG_AI and a text provider", () => {
  assert.equal(blogAiEnabled(parseAiEnv({ ENABLE_BLOG_AI: "true" })), false);
  assert.equal(blogAiEnabled(parseAiEnv({ ENABLE_BLOG_AI: "true", OPENROUTER_API_KEY_2: "key" })), true);
});

test("Vertex counts as a text provider only with AI_ALLOW_PAID", () => {
  assert.equal(textAiConfigured(parseAiEnv(vertex)), false);
  assert.equal(textAiConfigured(parseAiEnv({ ...vertex, AI_ALLOW_PAID: "true" })), true);
});

test("blog AI images need an image provider as well", () => {
  assert.equal(blogAiImagesEnabled(parseAiEnv({ ENABLE_BLOG_AI: "true", GEMINI_API_KEY: "key" })), false);
  assert.equal(blogAiImagesEnabled(parseAiEnv({ ENABLE_BLOG_AI: "true", GEMINI_API_KEY: "key", NVIDIA_API_KEY: "key" })), true);
});

test("chatbot is on by default with a provider key, and ENABLE_CHATBOT=false turns it off", () => {
  assert.equal(chatbotEnabled(parseAiEnv({})), false);
  assert.equal(chatbotEnabled(parseAiEnv({ NVIDIA_API_KEY: "key" })), true);
  assert.equal(chatbotEnabled(parseAiEnv({ NVIDIA_API_KEY: "key", ENABLE_CHATBOT: "false" })), false);
});

// The saved switches (#146). Nothing saved (undefined) keeps today's answer exactly; a saved value wins.
const chatbotRows: Array<[env: boolean, feature: boolean, config: boolean, saved: boolean | undefined, on: boolean]> = [
  [true, true, true, undefined, true],
  [true, true, false, undefined, false],
  [true, false, true, undefined, false],
  [true, false, false, undefined, false],
  [false, true, true, undefined, false],
  [false, true, false, undefined, false],
  [false, false, true, undefined, false],
  [false, false, false, undefined, false],
  [true, true, true, true, true],
  [true, true, false, true, true],
  [true, false, true, true, true],
  [true, false, false, true, true],
  [false, true, true, true, true],
  [false, true, false, true, true],
  [false, false, true, true, true],
  [false, false, false, true, true],
  [true, true, true, false, false],
  [true, true, false, false, false],
  [true, false, true, false, false],
  [true, false, false, false, false],
  [false, true, true, false, false],
  [false, true, false, false, false],
  [false, false, true, false, false],
  [false, false, false, false, false],
];

test("the chatbot switch: nothing saved is the environment and both settings; a saved value wins", () => {
  for (const [env, feature, config, saved, on] of chatbotRows) {
    const settings = { featureChatbotEnabled: feature, chatbotConfigEnabled: config };
    const label = JSON.stringify({ env, feature, config, saved });
    assert.equal(chatbotSwitchOn({ ENABLE_CHATBOT: env }, saved, settings), on, label);
  }
});

const blogRows: Array<[env: boolean, saved: boolean | undefined, on: boolean]> = [
  [false, undefined, false],
  [true, undefined, true],
  [false, true, true],
  [true, true, true],
  [false, false, false],
  [true, false, false],
];

test("the blog switch: nothing saved is ENABLE_BLOG_AI (off by default); a saved value wins", () => {
  for (const [env, saved, on] of blogRows) {
    assert.equal(blogSwitchOn({ ENABLE_BLOG_AI: env }, saved), on, JSON.stringify({ env, saved }));
  }
});

test("the switch variables are named only when a saved switch replaces them and they are set", () => {
  assert.deepEqual(retiredSwitchVariables({}, { chatbot: true, blog: true }), []);
  assert.deepEqual(retiredSwitchVariables({ ENABLE_CHATBOT: "false" }, {}), []);
  assert.deepEqual(retiredSwitchVariables({ ENABLE_CHATBOT: "false", ENABLE_BLOG_AI: "true" }, { chatbot: false }), ["ENABLE_CHATBOT"]);
  assert.deepEqual(retiredSwitchVariables({ ENABLE_CHATBOT: "  ", ENABLE_BLOG_AI: "true" }, { blog: true }), ["ENABLE_BLOG_AI"]);
  assert.deepEqual(retiredSwitchVariables({ ENABLE_CHATBOT: "true", ENABLE_BLOG_AI: "false" }, { chatbot: true, blog: false }), ["ENABLE_CHATBOT", "ENABLE_BLOG_AI"]);
});

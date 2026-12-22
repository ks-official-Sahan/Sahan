import assert from "node:assert/strict";
import { test } from "node:test";

import { chatPageOf, chatShownOn, questionsFor } from "./pages";

test("each path belongs to one page", () => {
  const expected: Record<string, string> = {
    "/": "home",
    "/works": "works",
    "/works/": "works",
    "/works/shop": "project",
    "/updates": "updates",
    "/updates/a-post": "post",
    "/privacy": "other",
    "/worksheet": "other",
    "/constructor": "other",
  };
  for (const [path, page] of Object.entries(expected)) assert.equal(chatPageOf(path), page, path);
});

test("a hidden page hides only itself", () => {
  assert.equal(chatShownOn({ hiddenPages: ["home"] }, "/"), false);
  assert.equal(chatShownOn({ hiddenPages: ["home"] }, "/about"), true);
  assert.equal(chatShownOn({ hiddenPages: ["works"] }, "/works/shop"), true);
  assert.equal(chatShownOn({ hiddenPages: [] }, "/"), true);
});

test("a page without its own questions shows the general list", () => {
  const settings = { suggestedQuestions: ["General?"], pageQuestions: { works: ["Works?"], about: [] } };
  assert.deepEqual(questionsFor(settings, "/works"), ["Works?"]);
  assert.deepEqual(questionsFor(settings, "/about"), ["General?"]);
  assert.deepEqual(questionsFor(settings, "/contact"), ["General?"]);
});

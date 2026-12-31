import assert from "node:assert/strict";
import { test } from "node:test";

import { mergePage } from "@/lib/cms/loaders";
import { CMS_PAGES } from "@/lib/cms/registry";

import { PAGES_WITHOUT_TEXT, pageSections } from "./pages";

test("a section hidden on its page is not in the chatbot's page text", () => {
  const home = mergePage("home", null);
  const titles = (content: typeof home) => pageSections("home", content).map((section) => section.title);
  const [question] = home.faq.questions;
  assert.ok(titles(home).includes(home.why.title) && titles(home).includes(question.question));

  const hidden = titles({ ...home, visibility: { ...home.visibility, why: false, faq: false, process: false } });
  assert.deepEqual(hidden, ["Home page"]);
});

test("the pages named as without text are exactly those that give none", () => {
  const empty = CMS_PAGES.filter((page) => pageSections(page, mergePage(page, null)).length === 0);
  assert.deepEqual(new Set(empty), PAGES_WITHOUT_TEXT);
});

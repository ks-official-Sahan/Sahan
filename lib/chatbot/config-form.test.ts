import assert from "node:assert/strict";
import { test } from "node:test";

import { parseChatbotConfigForm } from "@/lib/chatbot/config-form";
import { CHAT_PAGE_KEYS } from "@/lib/chatbot/pages";
import { chatbotConfigSchema } from "@/lib/settings/schema";

const current = chatbotConfigSchema.parse({ enabled: false, tone: "friendly", greeting: "Hello", trainingDataVersion: 7 });

function form(values: Record<string, string>, pages: readonly string[] = CHAT_PAGE_KEYS) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ tone: "casual", replyLength: "short", greeting: "Hey", dailyReplyLimit: "40", ...values })) data.set(name, value);
  for (const page of pages) data.append("pages", page);
  return data;
}

test("a row saved before these settings keeps its tone and greeting and shows the chatbot everywhere", () => {
  assert.equal(current.tone, "friendly");
  assert.equal(current.greeting, "Hello");
  assert.equal(current.personality, "");
  assert.equal(current.replyLength, "medium");
  assert.deepEqual([current.suggestedQuestions, current.pageQuestions, current.hiddenPages], [[], {}, []]);
});

test("reads the form and keeps what it does not hold", () => {
  const result = parseChatbotConfigForm(
    current,
    form(
      { personality: " Dry humour. ", suggestedQuestions: "One?\r\n\r\n Two? ", "pageQuestions.works": "Which stack?" },
      CHAT_PAGE_KEYS.filter((key) => key !== "contact")
    )
  );
  assert.ok(result.ok);
  assert.deepEqual(result.value, {
    ...current,
    tone: "casual",
    replyLength: "short",
    greeting: "Hey",
    dailyReplyLimit: 40,
    personality: "Dry humour.",
    suggestedQuestions: ["One?", "Two?"],
    pageQuestions: { works: ["Which stack?"] },
    hiddenPages: ["contact"],
  });
});

test("refuses text over the limits, next to the field it came from", () => {
  const result = parseChatbotConfigForm(
    current,
    form({ personality: "x".repeat(601), suggestedQuestions: "1\n2\n3\n4\n5", "pageQuestions.works": "x".repeat(121) })
  );
  assert.ok(!result.ok);
  assert.deepEqual(Object.keys(result.fieldErrors).sort(), ["pageQuestions.works", "personality", "suggestedQuestions"]);
});

test("an empty daily limit is an error, and 0 is a choice", () => {
  const empty = parseChatbotConfigForm(current, form({ dailyReplyLimit: " " }));
  assert.ok(!empty.ok);
  assert.deepEqual(Object.keys(empty.fieldErrors), ["dailyReplyLimit"]);
  const none = parseChatbotConfigForm(current, form({ dailyReplyLimit: "0" }));
  assert.ok(none.ok);
  assert.equal(none.value.dailyReplyLimit, 0);
});

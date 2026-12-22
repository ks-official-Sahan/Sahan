import assert from "node:assert/strict";
import { test } from "node:test";

import type { ModelPrompt } from "@sahan-sac/ai-core/guard";
import type { AiProvider, AiRunReport } from "@sahan-sac/ai-core/providers";

import { describeImage, searchWords, suggestLinks, suggestTitles } from "./suggestions";

function fake(reply: unknown, group = "gemini", model = "gemini-2.5-flash") {
  const prompts: ModelPrompt[] = [];
  const provider: AiProvider = {
    name: group,
    group,
    model,
    generate: async (prompt) => {
      prompts.push(prompt);
      return { ok: true, text: typeof reply === "string" ? reply : JSON.stringify(reply) };
    },
  };
  return { provider, prompts };
}

test("titles are trimmed, unique, never the present one, and logged as blog-tools", async () => {
  const { provider } = fake({ titles: ["  A  new title ", "A new title", "Old", "Another", "x".repeat(300)] });
  const reports: AiRunReport[] = [];
  const result = await suggestTitles({ title: "Old", contentText: "Body" }, { providers: [provider], record: (report) => reports.push(report) });
  assert.ok(result.ok);
  assert.deepEqual(result.titles.slice(0, 2), ["A new title", "Another"]);
  assert.equal(result.titles.length, 3);
  assert.ok(result.titles[2]!.length <= 200);
  assert.deepEqual(reports.map((report) => report.purpose), ["blog-tools"]);
});

test("an unreadable reply and a missing provider each give a reason", async () => {
  const unreadable = await suggestTitles({ title: "T", contentText: "B" }, { providers: [fake("not json").provider] });
  assert.deepEqual(unreadable, { ok: false, error: "The AI response could not be read. Try again." });
  assert.equal((await suggestTitles({ title: "T", contentText: "B" }, { providers: [] })).ok, false);
});

test("a link keeps only a listed page, once, on words that are in the post", async () => {
  const { provider, prompts } = fake({
    links: [
      { id: "https://evil.test", phrase: "edge cache" },
      { id: "post-1", phrase: "words not in it" },
      { id: "post-1", phrase: "edge cache" },
      { id: "post-1", phrase: "How" },
    ],
  });
  const result = await suggestLinks({ contentText: "How an edge cache works", candidates: [{ id: "post-1", title: "Caching", summary: "All about it" }] }, { providers: [provider] });
  assert.deepEqual(result, { ok: true, links: [{ id: "post-1", phrase: "edge cache" }] });
  assert.match(prompts[0]!.user, /post-1: Caching/);
});

test("with no page found, no AI is asked", async () => {
  const { provider, prompts } = fake({ links: [] });
  assert.deepEqual(await suggestLinks({ contentText: "text", candidates: [] }, { providers: [provider] }), { ok: true, links: [] });
  assert.equal(prompts.length, 0);
});

test("searchWords puts the title first, then the most used words", () => {
  assert.deepEqual(searchWords("Edge caching with Redis", "Tags tags tags, about postgres postgres and redis", 4), ["edge", "caching", "redis", "tags"]);
});

test("an image goes only to a provider that accepts images", async () => {
  const image = { mimeType: "image/png" as const, base64: "AAAA" };
  const text = fake({ alt: "blind guess" }, "groq", "openai/gpt-oss-20b");
  assert.equal((await describeImage({ image, title: "T" }, { providers: [text.provider] })).ok, false);
  assert.equal(text.prompts.length, 0);

  const vision = fake({ alt: " A red\nkite over a beach. " });
  assert.deepEqual(await describeImage({ image, title: "T" }, { providers: [text.provider, vision.provider] }), { ok: true, alt: "A red kite over a beach." });
  assert.deepEqual(vision.prompts[0]!.image, image);
});

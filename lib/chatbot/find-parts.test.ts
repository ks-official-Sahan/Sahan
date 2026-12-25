import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import type { KnowledgeKind, KnowledgePartRow } from "@/lib/data/knowledge";

import { findParts as findWith } from "./find-parts";
import { knowledgeText } from "./knowledge";
import { VOYAGE_MODEL } from "./voyage/client";
import type { VoyageAnswer } from "./voyage/search";

const row = (id: string, over: Partial<KnowledgePartRow> = {}): KnowledgePartRow => ({
  id, kind: "work" as KnowledgeKind, refId: id, part: 0, title: id, text: `Work: ${id}`, url: `/works/${id}`, core: false, blockedReason: null, updatedAt: new Date(0), ...over,
});
const owner = row("owner", { kind: "owner", core: true, text: "Email: a@b.c", url: "/about" });
const services = row("services", { kind: "service", core: true, text: "Service: mobile apps", url: "/about" });

function reader(found: KnowledgePartRow[], core = [owner, services]) {
  const searches: string[] = [];
  return {
    searches,
    core: async () => core,
    search: async (text: string) => {
      searches.push(text);
      return found.map((part) => ({ ...part, rank: 1 }));
    },
  };
}
const findParts = (question: string, turns: readonly ChatTurn[], source: ReturnType<typeof reader>, voyage: VoyageAnswer = { ok: false, note: "Voyage has no key" }) =>
  findWith(question, turns, source, async () => voyage);
const ids = (parts: readonly { id: string }[]) => parts.map((part) => part.id);

test("the core is always sent, first and once, with one search for the question", async () => {
  const source = reader([services, row("shop")]);
  const found = await findParts("Which mobile shop?", [], source);
  assert.deepEqual(ids(found.parts), ["owner", "services", "shop"]);
  assert.deepEqual(found.parts.map((part) => part.matched), [false, true, true]);
  assert.equal(found.matched, true);
  assert.equal(found.search, "text");
  assert.equal(source.searches.length, 1);
});

test("nothing found: only the core, and the question did not match", async () => {
  const found = await findParts("Pizza recipe?", [], reader([]));
  assert.deepEqual(ids(found.parts), ["owner", "services"]);
  assert.equal(found.matched, false);
  assert.equal((await findParts("What can you do?", [], reader([]))).matched, null);
});

test("a follow-up searches with the earlier turns, and parts about the question come first", async () => {
  const source = reader([row("shop"), row("clinic")]);
  const found = await findParts("And the clinic?", [{ role: "user", content: "Tell me about shop" }], source);
  assert.match(source.searches[0], /^And the clinic\?[^]*shop/);
  assert.deepEqual(ids(found.parts).slice(2), ["clinic", "shop"]);
  // Only the earlier turn matches: the part is sent, the question itself matched nothing.
  const later = await findParts("Anything cheaper?", [{ role: "user", content: "shop" }], reader([row("shop")]));
  assert.deepEqual(ids(later.parts).slice(2), ["shop"]);
  assert.equal(later.matched, false);
});

test("a visitor's word for a kind finds that kind, before other matches", async () => {
  const source = reader([row("shop"), row("job", { kind: "experience", text: "Experience: Engineer" })]);
  const found = await findParts("Where have you worked?", [], source);
  assert.match(source.searches[0], /experience/);
  assert.deepEqual(ids(found.parts).slice(2), ["job", "shop"]);
});

test("the size is fixed, and the text is exactly the parts returned", async () => {
  const found = await findParts("work", [], reader(Array.from({ length: 50 }, (_, index) => row(`w${index}`, { text: `Work ${"x".repeat(1400)}` }))));
  const { text } = knowledgeText(found);
  assert.ok(text.length < 33_000);
  assert.ok(found.parts.length > 5 && found.parts.length < 50);
  for (const part of found.parts) assert.ok(text.includes(`### ${part.title}\n`));
});

const prepared = (id: string, over = {}) => ({ ...row(id, over), rank: 0.8, vectorModel: VOYAGE_MODEL });

test("without Voyage the text search answers, and the note says why", async () => {
  const found = await findParts("Which shop?", [], reader([row("shop")]));
  assert.deepEqual([found.search, found.searchNote], ["text", "Voyage has no key"]);
  assert.deepEqual(ids(found.parts).slice(2), ["shop"]);
});

test("Voyage's parts come first and once, the core still leads, and there is no note", async () => {
  const found = await findParts("Which shop?", [], reader([prepared("shop-a"), prepared("shop-b")]), { ok: true, own: [prepared("market"), prepared("shop-b")], around: [prepared("earlier")] });
  assert.deepEqual(ids(found.parts), ["owner", "services", "market", "shop-b", "earlier", "shop-a"]);
  assert.deepEqual([found.search, found.searchNote], ["voyage", null]);
});

test("a part without a current vector is still found, before Voyage's own fill the size limit", async () => {
  const long = { text: `Work ${"x".repeat(1400)}` };
  const own = Array.from({ length: 30 }, (_, index) => prepared(`v${index}`, long));
  for (const vectorModel of [null, "voyage-old"]) {
    const found = await findParts("Which shop?", [], reader([{ ...row("shop"), vectorModel } as KnowledgePartRow]), { ok: true, own, around: [] });
    assert.deepEqual(ids(found.parts).slice(2, 5), ["v0", "shop", "v1"]);
  }
});

test("a question in other words counts as matched when Voyage finds it, a thank-you never does", async () => {
  const voyage: VoyageAnswer = { ok: true, own: [prepared("clinic")], around: [] };
  assert.equal((await findParts("Medical software?", [], reader([]), voyage)).matched, true);
  assert.equal((await findParts("Medical software?", [], reader([]), { ok: true, own: [], around: [prepared("clinic")] })).matched, false);
  assert.equal((await findParts("Thanks!", [], reader([]), voyage)).matched, null);
});

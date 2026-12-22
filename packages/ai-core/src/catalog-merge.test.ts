import assert from "node:assert/strict";
import { test } from "node:test";

import { builtInModels, resolvePrice, type BuiltInModel } from "./catalog";
import { mergeModels, type CatalogModel } from "./catalog-merge";

const builtIn: BuiltInModel[] = [
  { id: "a-priced", label: "A", efforts: ["low"], price: { input: 1, output: 2 }, checkedAt: "2026-12-10" },
  { id: "b-unpriced", label: "B", efforts: [], price: null, checkedAt: null },
];

const byId = (list: CatalogModel[], id: string): CatalogModel => list.find((model) => model.id === id)!;

test("no live list: the built-in list alone, each marked built_in with its built-in price", () => {
  const merged = mergeModels({ builtIn, live: null, changed: {} });
  assert.deepEqual(
    merged.map((m) => [m.id, m.status, m.price, m.priceSource]),
    [
      ["a-priced", "built_in", { input: 1, output: 2 }, "built_in"],
      ["b-unpriced", "built_in", null, "unknown"],
    ],
  );
});

test("live list matching the built-in list: every built-in model listed, prices kept", () => {
  const merged = mergeModels({ builtIn, live: ["a-priced", "b-unpriced"], changed: {} });
  assert.deepEqual(merged.map((m) => m.status), ["listed", "listed"]);
  assert.equal(byId(merged, "a-priced").checkedAt, "2026-12-10");
});

test("a new live model is selectable with its price unknown, never free or 0", () => {
  const merged = mergeModels({ builtIn, live: ["a-priced", "b-unpriced", "brand-new"], changed: {} });
  const added = byId(merged, "brand-new");
  assert.equal(added.status, "new");
  assert.equal(added.price, null);
  assert.equal(added.priceSource, "unknown");
  assert.equal(added.checkedAt, null);
  assert.deepEqual(added.efforts, []);
});

test("a built-in model missing from the live list is marked not offered now and kept", () => {
  const merged = mergeModels({ builtIn, live: ["b-unpriced"], changed: {} });
  assert.equal(byId(merged, "a-priced").status, "not_offered_now");
  assert.deepEqual(byId(merged, "a-priced").price, { input: 1, output: 2 });
  assert.equal(merged.length, 2);
});

test("an empty live list marks every built-in model not offered now", () => {
  const merged = mergeModels({ builtIn, live: [], changed: {} });
  assert.deepEqual(merged.map((m) => m.status), ["not_offered_now", "not_offered_now"]);
});

test("a developer's change wins over the built-in price, and applies to a new live model too", () => {
  const merged = mergeModels({ builtIn, live: ["a-priced", "brand-new"], changed: { "a-priced": { input: 3, output: 4 }, "brand-new": { input: 0.5, output: 1 } } });
  assert.deepEqual(byId(merged, "a-priced").price, { input: 3, output: 4 });
  assert.equal(byId(merged, "a-priced").priceSource, "changed");
  assert.deepEqual(byId(merged, "brand-new").price, { input: 0.5, output: 1 });
  assert.equal(byId(merged, "brand-new").priceSource, "changed");
});

test("a change for an unpriced built-in model makes it priced", () => {
  const merged = mergeModels({ builtIn, live: null, changed: { "b-unpriced": { input: 2, output: 2 } } });
  assert.equal(byId(merged, "b-unpriced").priceSource, "changed");
  assert.deepEqual(byId(merged, "b-unpriced").price, { input: 2, output: 2 });
});

test("a live id listed twice is not added twice", () => {
  const merged = mergeModels({ builtIn, live: ["x", "x"], changed: {} });
  assert.equal(merged.filter((m) => m.id === "x").length, 1);
});

test("resolvePrice: a change, then the built-in price, then unknown", () => {
  assert.deepEqual(resolvePrice({ input: 9, output: 9 }, builtIn[0]), { input: 9, output: 9 });
  assert.deepEqual(resolvePrice(undefined, builtIn[0]), { input: 1, output: 2 });
  assert.equal(resolvePrice(undefined, builtIn[1]), null);
  assert.equal(resolvePrice(undefined, undefined), null);
});

test("the built-in catalogue: Claude prices carry a checked date; unpriced entries carry none", () => {
  const claude = builtInModels("anthropic");
  assert.ok(claude.length > 0);
  for (const model of claude) {
    assert.ok(model.price && model.checkedAt, model.id);
  }
  assert.deepEqual(builtInModels("vertex").map((m) => [m.price, m.checkedAt]), [[null, null]]);
  assert.deepEqual(builtInModels("unknown-provider"), []);
});

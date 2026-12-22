import assert from "node:assert/strict";
import { test } from "node:test";

import { builtInModels, type BuiltInModel } from "./catalog";
import { mergeModels, type CatalogModel } from "./catalog-merge";

const builtIn: BuiltInModel[] = [
  { id: "a-priced", label: "A", efforts: ["low"], price: { input: 1, output: 2 }, checkedAt: "2026-12-10", freeTier: false, note: null },
  { id: "b-unpriced", label: "B", efforts: [], price: null, checkedAt: null, freeTier: false, note: null },
];
const live = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
const byId = (list: CatalogModel[], id: string): CatalogModel => list.find((model) => model.id === id)!;
const base = { builtIn, changed: {}, paidUse: false };

test("no live list: the built-in list alone, each marked built_in with its built-in price", () => {
  const merged = mergeModels({ ...base, live: null });
  assert.deepEqual(
    merged.map((m) => [m.id, m.status, m.price, m.priceSource]),
    [
      ["a-priced", "built_in", { input: 1, output: 2 }, "built_in"],
      ["b-unpriced", "built_in", null, "unknown"],
    ],
  );
});

test("live list matching the built-in list: every built-in model listed, prices kept", () => {
  const merged = mergeModels({ ...base, live: live("a-priced", "b-unpriced") });
  assert.deepEqual(merged.map((m) => m.status), ["listed", "listed"]);
  assert.equal(byId(merged, "a-priced").checkedAt, "2026-12-10");
});

test("a new live model is selectable with its label, price unknown and efforts unknown, never free", () => {
  const merged = mergeModels({ ...base, live: [...live("a-priced", "b-unpriced"), { id: "brand-new", label: "Brand New" }] });
  const added = byId(merged, "brand-new");
  assert.equal(added.status, "new");
  assert.equal(added.label, "Brand New");
  assert.equal(added.price, null);
  assert.equal(added.priceSource, "unknown");
  assert.equal(added.checkedAt, null);
  assert.equal(added.efforts, null);
});

test("a built-in model missing from the live list is marked not offered now and kept", () => {
  const merged = mergeModels({ ...base, live: live("b-unpriced") });
  assert.equal(byId(merged, "a-priced").status, "not_offered_now");
  assert.deepEqual(byId(merged, "a-priced").price, { input: 1, output: 2 });
  assert.equal(merged.length, 2);
});

test("an empty live list marks every built-in model not offered now", () => {
  assert.deepEqual(mergeModels({ ...base, live: [] }).map((m) => m.status), ["not_offered_now", "not_offered_now"]);
});

test("a developer's change wins over the built-in price, and applies to a new live model too", () => {
  const merged = mergeModels({ builtIn, live: live("a-priced", "brand-new"), changed: { "a-priced": { input: 3, output: 4 }, "brand-new": { input: 0.5, output: 1 } }, paidUse: false });
  assert.deepEqual(byId(merged, "a-priced").price, { input: 3, output: 4 });
  assert.equal(byId(merged, "a-priced").priceSource, "changed");
  assert.deepEqual(byId(merged, "brand-new").price, { input: 0.5, output: 1 });
  assert.equal(byId(merged, "brand-new").priceSource, "changed");
});

test("a live id listed twice is added once", () => {
  assert.equal(mergeModels({ ...base, live: live("x", "x") }).filter((m) => m.id === "x").length, 1);
});

test("a model id that is an Object prototype key is not read from the changes", () => {
  const merged = mergeModels({ builtIn: [], live: live("constructor", "toString"), changed: {}, paidUse: false });
  assert.deepEqual(merged.map((m) => [m.price, m.priceSource]), [
    [null, "unknown"],
    [null, "unknown"],
  ]);
});

test("a free-tier model is free without paid use, and its price is unknown with paid use; a change still wins", () => {
  const free: BuiltInModel[] = [{ id: "f", label: "F", efforts: [], price: { input: 0, output: 0 }, checkedAt: "2026-09-26", freeTier: true, note: null }];
  const off = mergeModels({ builtIn: free, live: null, changed: {}, paidUse: false })[0];
  assert.deepEqual(off.price, { input: 0, output: 0 });
  const paid = mergeModels({ builtIn: free, live: null, changed: {}, paidUse: true })[0];
  assert.equal(paid.price, null);
  assert.equal(paid.priceSource, "unknown");
  assert.equal(paid.freeTier, true);
  const edited = mergeModels({ builtIn: free, live: null, changed: { f: { input: 2, output: 2 } }, paidUse: true })[0];
  assert.deepEqual(edited.price, { input: 2, output: 2 });
});

test("the built-in price is kept on the row, so 'use built-in price' can say what it would be", () => {
  const merged = mergeModels({ builtIn, live: null, changed: { "b-unpriced": { input: 2, output: 2 } }, paidUse: false });
  assert.equal(byId(merged, "b-unpriced").builtInPrice, null);
  assert.equal(byId(merged, "b-unpriced").priceSource, "changed");
});

test("the built-in catalogue: Claude prices carry a checked date; unpriced entries carry none", () => {
  const claude = builtInModels("anthropic");
  assert.ok(claude.length > 0);
  for (const model of claude.filter((m) => m.price)) assert.ok(model.checkedAt, model.id);
  assert.deepEqual(builtInModels("vertex").map((m) => [m.price, m.checkedAt]), [[null, null]]);
  assert.deepEqual(builtInModels("unknown-provider"), []);
  assert.deepEqual(builtInModels("__proto__"), []);
});

test("Claude Haiku 5.5 carries its over-100K note; Gemini and NVIDIA are free tier", () => {
  const haiku = builtInModels("anthropic").find((m) => m.id === "claude-haiku-5-5")!;
  assert.match(haiku.note ?? "", /100K/);
  for (const provider of ["gemini", "nvidia"]) {
    for (const model of builtInModels(provider)) assert.equal(model.freeTier, true, `${provider}/${model.id}`);
  }
});

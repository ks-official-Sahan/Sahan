import assert from "node:assert/strict";
import { test } from "node:test";

import { explainChain, limitsOf, mayTakeFiles, orderUploads, uploadTypeOf, type UploadChains } from "./upload-chain";

const account = (id: string, change: { capBytes?: number; readOnly?: boolean; source?: "panel" | "environment" } = {}) => ({
  id,
  provider: "cloudinary" as const,
  slot: 0,
  cloudName: id,
  apiKey: "k",
  apiSecret: "s",
  capBytes: change.capBytes ?? null,
  readOnly: change.readOnly ?? false,
  source: change.source ?? ("panel" as const),
});
const uploads = [account("a"), account("b"), account("c")];
const order = (type: Parameters<typeof orderUploads>[0], chains: UploadChains, accounts = uploads) => orderUploads(type, accounts, chains).map((each) => each.id);

test("while no Main upload chain is saved, the usable accounts take files in their present order", () => {
  assert.deepEqual(order("image", {}), ["a", "b", "c"]);
});

test("a type follows the Main upload chain until it has its own", () => {
  assert.deepEqual(order("image", { main: ["c", "a"] }), ["c", "a"]);
  assert.deepEqual(order("video", { main: ["c", "a"], video: ["b"] }), ["b"]);
  assert.deepEqual(order("video", { video: ["b"] }), ["b"]);
  assert.deepEqual(order("image", { video: ["b"] }), ["a", "b", "c"]);
});

test("an own chain with no usable account takes nothing: no other chain steps in", () => {
  assert.deepEqual(order("video", { main: ["a"], video: ["gone", "untested"] }), []);
});

test("an id that no longer exists is ignored", () => {
  assert.deepEqual(order("image", { main: ["gone", "b"] }), ["b"]);
});

test("chains do not apply while environment accounts are the fallback", () => {
  const environment = [account("env-1", { source: "environment" }), account("env-2", { source: "environment" })];
  assert.deepEqual(order("image", { main: ["a"], image: ["b"] }, environment), ["env-1", "env-2"]);
});

test("limits name what keeps a usable account from a file of this size", () => {
  const accounts = [account("a"), account("full"), account("tight", { capBytes: 100 }), account("paused", { readOnly: true })];
  const state = { full: new Set(["full"]), usedBytes: new Map([["tight", 90]]) };
  assert.deepEqual(limitsOf(accounts, 20, state), { full: "full", tight: "over-cap", paused: "read-only" });
  assert.deepEqual(limitsOf(accounts, 10, state), { full: "full", paused: "read-only" });
});

const saved = [
  { id: "paused", name: "Paused", readOnly: true, testPassed: true },
  { id: "untested", name: "Untested", readOnly: false, testPassed: null },
  { id: "sealed", name: "Sealed", readOnly: false, testPassed: true },
  { id: "full", name: "Full", readOnly: false, testPassed: true },
  { id: "capped", name: "Capped", readOnly: false, testPassed: true },
  { id: "a", name: "A", readOnly: false, testPassed: true },
  { id: "b", name: "B", readOnly: false, testPassed: true },
];

test("a chain says which account takes the next file, and why each other one is skipped", () => {
  const facts = { accounts: saved, usable: ["full", "capped", "a", "b"], limits: { full: "full", capped: "over-cap" } as const };
  assert.deepEqual(explainChain(["gone", "paused", "untested", "sealed", "full", "capped", "a", "b"], facts), {
    next: "a",
    skipped: { gone: "unknown", paused: "read-only", untested: "not-tested", sealed: "unreadable", full: "full", capped: "over-cap" },
  });
});

test("a chain where every account is skipped has no next account", () => {
  assert.equal(explainChain(["paused", "gone"], { accounts: saved, usable: [], limits: {} }).next, null);
});

test("the account the page names is the first one an upload uses", () => {
  const accounts = [account("full"), account("a"), account("b")];
  const limits = limitsOf(accounts, 1, { full: new Set(["full"]), usedBytes: new Map() });
  const chain = ["gone", "full", "b", "a"];
  const used = orderUploads("image", accounts, { main: chain }).filter((each) => mayTakeFiles(each.id, limits));
  assert.equal(explainChain(chain, { accounts: saved, usable: accounts.map((each) => each.id), limits }).next, used[0].id);
  assert.equal(used[0].id, "b");
});

test("the format of a browser upload gives its type", () => {
  assert.deepEqual(["png", "PDF", "webm"].map(uploadTypeOf), ["image", "document", "video"]);
});

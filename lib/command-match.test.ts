import assert from "node:assert/strict";
import { test } from "node:test";

import { matchCommand, pickRecent, pushRecent, rankCommands, scoreCommand } from "./command-match";

test("empty query matches everything with no highlight", () => {
  assert.deepEqual(matchCommand("  ", "Leads"), { score: 0, indices: [] });
});

test("substring matches highlight contiguous letters, case-insensitive", () => {
  assert.deepEqual(matchCommand("LEA", "Leads")?.indices, [0, 1, 2]);
});

test("scattered letters match in order and fail out of order", () => {
  assert.deepEqual(matchCommand("bkp", "Backups")?.indices, [0, 3, 5]);
  assert.equal(matchCommand("pkb", "Backups"), null);
});

test("word-start and substring matches outrank scattered ones", () => {
  const prefix = matchCommand("set", "Settings")!.score;
  const mid = matchCommand("set", "Reset")!.score;
  const scattered = matchCommand("set", "Sessions list")!.score;
  assert.ok(prefix > mid && mid > scattered);
});

test("accents and case fold, and indices still point into the original label", () => {
  assert.deepEqual(matchCommand("resume", "Résumé")?.indices, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(matchCommand("CAFE", "Le café")?.indices, [3, 4, 5, 6]);
});

test("words match in any order, against label or keywords", () => {
  const item = { id: "new-post", label: "New post", keywords: "blog write article" };
  assert.deepEqual(scoreCommand("post new", item)?.indices, [0, 1, 2, 4, 5, 6, 7]);
  assert.ok(scoreCommand("write new", item));
  assert.equal(scoreCommand("post delete", item), null);
});

test("keyword-only hits rank below label hits", () => {
  const label = scoreCommand("cv", { id: "a", label: "View CV" })!.score;
  const keyword = scoreCommand("cv", { id: "b", label: "Experience", keywords: "cv resume" })!.score;
  assert.ok(label > keyword);
  assert.deepEqual(scoreCommand("cv", { id: "b", label: "Experience", keywords: "cv resume" })!.indices, []);
});

test("rankCommands keeps group order, drops empty groups, numbers rows across groups", () => {
  const groups = [
    { heading: "Pages", items: [{ id: "/leads", label: "Leads" }, { id: "/users", label: "Users" }] },
    { heading: "Create", items: [{ id: "new-lead", label: "New lead" }] },
    { heading: "Theme", items: [{ id: "dark", label: "Dark theme" }] },
  ];
  const ranked = rankCommands(groups, "lead");
  assert.deepEqual(ranked.map((g) => g.heading), ["Pages", "Create"]);
  assert.deepEqual(ranked.flatMap((g) => g.items.map((row) => [row.item.id, row.index])), [["/leads", 0], ["new-lead", 1]]);
});

test("searchOnly groups wait for a query, and perGroup caps long groups", () => {
  const posts = { heading: "Posts", searchOnly: true, items: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, label: `Post ${i}` })) };
  assert.deepEqual(rankCommands([posts], ""), []);
  assert.equal(rankCommands([posts], "post", 6)[0].items.length, 6);
});

test("recents keep only ids the user can still run, newest first, deduplicated", () => {
  const items = [{ id: "/a", label: "A" }, { id: "/b", label: "B" }];
  assert.deepEqual(pickRecent(["/b", "/gone", "/b", "/a", 7], items).map((i) => i.id), ["/b", "/a"]);
  assert.deepEqual(pickRecent("not-an-array", items), []);
  assert.deepEqual(pushRecent(["/a", "/b", 3], "/b"), ["/b", "/a"]);
  assert.deepEqual(pushRecent(null, "/a"), ["/a"]);
  assert.equal(pushRecent(["1", "2", "3", "4", "5"], "6").length, 5);
});

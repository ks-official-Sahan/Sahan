import assert from "node:assert/strict";
import { test } from "node:test";

import { PRESERVED_TABLES } from "./admin-restore";
import { RESTORE_GROUPS, blockedGroups, blockersOf, closeGroups, groupDependencies, groupOf, parseGroupList, tablesToKeep } from "./groups";

// The live schema's cross-group foreign keys, [child, parent].
const KEYS = [
  ["monitor_products", "projects"],
  ["posts", "media_assets"],
  ["chat_sessions", "inquiries"],
  ["feedback", "service_groups"],
  ["services", "service_groups"],
  ["posts", "users"],
] as const;
const PRESERVED = new Set(["users"]);

test("groupDependencies pulls a child's group in with its parent's, skipping preserved tables and same-group keys", () => {
  assert.deepEqual(groupDependencies(KEYS, PRESERVED), { work: ["feedback", "monitoring"], media: ["blog"], leads: ["chatbot"] });
});

test("closeGroups follows dependencies transitively and returns a sorted set", () => {
  const needs = { work: ["feedback", "monitoring"], monitoring: ["trash"] } as const;
  assert.deepEqual(closeGroups(["work"], needs), ["feedback", "monitoring", "trash", "work"]);
  assert.deepEqual(closeGroups(["blog", "blog"], needs), ["blog"]);
});

test("groupOf puts an unlisted table under other", () => {
  assert.equal(groupOf("posts"), "blog");
  assert.equal(groupOf("ai_credentials"), "aiSetup");
  assert.equal(groupOf("ai_usage_daily"), "aiSetup");
  assert.equal(groupOf("media_accounts"), "media", "files are restored with the accounts they name");
  assert.equal(groupOf("table_added_later"), "other");
});

test("parseGroupList accepts spaces and repeats, and rejects the whole value on one unknown key", () => {
  assert.deepEqual(parseGroupList(" work, blog,work "), ["blog", "work"]);
  assert.equal(parseGroupList("work,users"), null);
  assert.equal(parseGroupList(""), null);
});

test("tablesToKeep keeps the preserved tables and every table outside the chosen groups", () => {
  const kept = tablesToKeep(["users", "posts", "post_revisions", "projects", "settings", "mystery"], ["blog"], new Set(["users"]));
  assert.deepEqual([...kept].sort(), ["mystery", "projects", "settings", "users"]);
});

test("an older backup blocks parts that newer live tables depend on, and parts whose table is gone", () => {
  const preserved = new Set(["users"]);
  const backup = ["service_groups", "services", "inquiries", "legacy_table", "users"];
  const live = new Set(["service_groups", "services", "inquiries", "feedback", "users"]);
  const keys = [
    ["feedback", "service_groups"],
    ["services", "service_groups"],
    ["sessions", "users"],
  ] as const;
  const blocked = blockedGroups(backup, live, keys, preserved);
  assert.deepEqual(blocked[groupOf("service_groups")], ["feedback"]);
  assert.deepEqual(blocked[groupOf("legacy_table")], ["legacy_table"]);
  assert.equal(blocked[groupOf("inquiries")], undefined);
  // A part that pulls in a blocked one is blocked too.
  const needs = { leads: [groupOf("service_groups")] } as Record<string, ReturnType<typeof groupOf>[]>;
  assert.deepEqual(blockersOf(["leads"], needs, blocked), ["feedback"]);
  assert.deepEqual(blockersOf(["leads"], {}, blocked), []);
});

test("strict-limit counters are in no restore group and are preserved: a restore never lowers a counter", () => {
  assert.equal(groupOf("ai_strict_counters"), "other");
  const keys = RESTORE_GROUPS.flatMap((group) => group.tables) as string[];
  assert.equal(keys.includes("ai_strict_counters"), false);
  assert.equal(PRESERVED_TABLES.includes("ai_strict_counters"), true);
});

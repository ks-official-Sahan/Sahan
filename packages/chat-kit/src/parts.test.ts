import assert from "node:assert/strict";
import { test } from "node:test";

import { BLOCKED_SECRET, buildParts, PART_LENGTH, partHash, partsText } from "./parts";

// Built at run time so no secret scanner reads this file as a leak.
const SECRET = ["ghp", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("_");

test("buildParts numbers the parts of all sections and leaves empty ones out", () => {
  const parts = buildParts([{ title: "One", text: "First.", url: "/a", core: true }, { title: "Empty", text: "  " }, { title: "Two", text: "Second." }]);
  assert.deepEqual(
    parts.map(({ part, title, text, url, core, blockedReason }) => ({ part, title, text, url, core, blockedReason })),
    [
      { part: 0, title: "One", text: "First.", url: "/a", core: true, blockedReason: null },
      { part: 1, title: "Two", text: "Second.", url: null, core: false, blockedReason: null },
    ],
  );
  assert.equal(parts[0].hash, partHash("One", "First."));
});

test("a long text is cut at breaks, within the limit, and loses no word", () => {
  const text = Array.from({ length: 900 }, (_, index) => `word${index}`).join(" ");
  const parts = buildParts([{ title: "Long", text }]);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => part.text.length <= PART_LENGTH));
  assert.equal(parts.map((part) => part.text).join(" "), text);
});

test("a text without breaks is still cut, never inside a surrogate pair", () => {
  const text = `a${"\u{1F600}".repeat(PART_LENGTH)}`;
  const parts = buildParts([{ title: "Emoji", text }]);
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.ok(parts.every((part) => part.text.isWellFormed()));
});

test("a section with a secret is blocked with a reason and without its text; the others stay", () => {
  const [bad, good] = buildParts([{ title: "Notes", text: `Use ${SECRET} here`, core: true }, { title: "Fine", text: "Hello" }]);
  assert.deepEqual([bad.text, bad.core, bad.blockedReason, bad.title], ["", false, BLOCKED_SECRET, "Notes"]);
  assert.equal(good.blockedReason, null);
});

test("a secret in the title or address is not stored either", () => {
  const parts = buildParts([{ title: `Key ${SECRET}`, text: "x" }, { title: "Link", text: "x", url: `https://example.com/?t=${SECRET}` }]);
  assert.ok(parts.every((part) => part.blockedReason === BLOCKED_SECRET));
  assert.equal(JSON.stringify(parts).includes(SECRET), false);
});

test("a secret that a cut would split is still seen", () => {
  const parts = buildParts([{ title: "Long", text: `${"x".repeat(PART_LENGTH - 10)}\n${SECRET} ${"y ".repeat(200)}` }]);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].blockedReason, BLOCKED_SECRET);
});

test("partsText keeps to its limit, shortens long parts and names the page once", () => {
  const parts = [
    { title: "A", text: "Page: /a", url: "/a" },
    { title: "B", text: "b".repeat(500), url: "/b" },
    { title: "C", text: "short", url: null },
  ];
  const text = partsText(parts, { maxLength: 200, maxPartLength: 50 });
  assert.equal(text.match(/\/a/g)?.length, 1);
  assert.ok(text.includes(`${"b".repeat(50)}...\nPage: /b`));
  assert.ok(partsText(parts, { maxLength: 40 }).length <= 40);
  assert.ok(partsText(parts, { maxLength: 40 }).includes("short"));
});

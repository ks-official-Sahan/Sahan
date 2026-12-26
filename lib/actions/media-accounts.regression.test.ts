import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Source-order rule for the Media account actions (ticket #200): the permission
// check is the first statement, and its refusal comes before anything else.
const source = readFileSync(new URL("./media-accounts.ts", import.meta.url), "utf8");
const actions = [...source.matchAll(/export async function (\w+)\([^)]*\) \{\n([\s\S]*?)\n\}/g)].map(([, name, body]) => ({ name, body }));

const PERMISSION: Record<string, string> = {
  createMediaAccountAction: "manageMediaAccounts",
  importMediaAccountAction: "manageMediaAccounts",
  updateMediaAccountAction: "manageMediaAccounts",
  setMediaAccountLimitsAction: "manageMediaAccounts",
  testMediaAccountAction: "manageMediaAccounts",
  removeMediaAccountAction: "manageMediaAccounts",
  revealMediaAccountFieldAction: "revealMediaCredentials",
  reencryptMediaAccountsAction: "revealMediaCredentials",
};

test("every exported action is known here", () => {
  assert.equal(source.match(/^export (async function|const|function)/gm)?.length, actions.length);
  assert.deepEqual(actions.map(({ name }) => name).sort(), Object.keys(PERMISSION).sort());
});

test("every action checks its own permission before it does anything", () => {
  for (const { name, body } of actions) {
    const [first, second] = body.split("\n").map((line) => line.trim());
    assert.equal(first, `const auth = await authorizeAction("${PERMISSION[name]}");`, name);
    assert.equal(second, 'if (!auth.ok) return refuse("not_allowed");', name);
  }
});

test("every action that changes an account refreshes what was kept of it", () => {
  for (const { name, body } of actions) assert.equal(body.includes("applied("), name !== "revealMediaAccountFieldAction", name);
});

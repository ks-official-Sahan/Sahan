import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Source-order rule for the saved-credential actions (spec 5.3, ticket #136): the
// permission check comes first, and the work (the core call) comes after it.
// Every action is one exported async function in this file.
const source = readFileSync(new URL("./ai-credentials.ts", import.meta.url), "utf8");

test("every exported action checks its permission before any work", () => {
  const actions = [...source.matchAll(/export async function (\w+)\(input: unknown\) \{([\s\S]*?)\n\}\n/g)];
  assert.equal(actions.length, 3, "save, reveal and remove");
  for (const [, name, body] of actions) {
    const gate = body.indexOf("authorizeAction(");
    const work = body.search(/(saveCredential|revealCredential|removeCredential)\(/);
    assert.ok(gate >= 0, `${name} calls authorizeAction`);
    assert.ok(work > gate, `${name} checks its permission before the core call`);
  }
});

test("reveal needs manageAiProviders; save and remove need manageAi", () => {
  assert.match(source, /revealAiCredentialAction[\s\S]*?authorizeAction\("manageAiProviders"\)/);
  assert.match(source, /saveAiCredentialAction[\s\S]*?authorizeAction\("manageAi"\)/);
  assert.match(source, /removeAiCredentialAction[\s\S]*?authorizeAction\("manageAi"\)/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Source-order rule for the Upload chain actions (#201): the permission check
// comes first, before the input is read and before the core call.
const source = readFileSync(new URL("./media-chains.ts", import.meta.url), "utf8");

test("every exported action checks manageMediaAccounts before any work", () => {
  const actions = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}\n/g)];
  assert.equal(actions.length, 1, "save");
  for (const [, name, body] of actions) {
    assert.match(body.trimStart(), /^const auth = await authorizeAction\("manageMediaAccounts"\);\n\s*if \(!auth\.ok\) return /, `${name} authorizes first`);
    assert.ok(body.indexOf("saveUploadChain(") > 0, `${name} calls the core`);
  }
});

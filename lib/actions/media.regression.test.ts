import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Source-order rule for the media actions: the permission check comes before any work.
const source = readFileSync(new URL("./media.ts", import.meta.url), "utf8");

test("every media action checks its permission before any work; the site sync needs manageMediaAccounts", () => {
  const actions = source.split("export async function ").slice(1);
  const work = /(registerUploadService|updateMediaService|deleteMediaService|safeParse|syncSiteFilesStep)\(/;
  assert.deepEqual(actions.map((action) => action.slice(0, action.indexOf("("))), ["registerUpload", "updateMedia", "deleteMedia", "syncSiteFilesAction"]);
  for (const action of actions) {
    const gate = action.indexOf("await authorizeAction(");
    assert.ok(gate > 0 && action.search(work) > gate, action.slice(0, 30));
  }
  assert.match(actions[3], /authorizeAction\("manageMediaAccounts"\)/);
});

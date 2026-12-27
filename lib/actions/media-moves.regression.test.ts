import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Source-order rule, as in ai-credentials.regression.test.ts: an action needs a
// request and a session, so its order is checked in the source.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const source = read("./media-moves.ts");
const actions = new Map([...source.matchAll(/export async function (\w+)\([\s\S]*?\n\}\n/g)].map(([body, name]) => [name, body]));

test("every move action checks manageMediaAccounts before it reads its input", () => {
  assert.deepEqual([...actions.keys()], ["planMediaMoveAction", "startMediaMoveAction", "steerMediaMoveAction", "undoMediaMoveItemAction", "mediaMoveProgressAction"]);
  for (const [name, body] of actions) {
    assert.match(body, /\{\n {2}const auth = await authorizeAction\("manageMediaAccounts"\);\n {2}if \(!auth\.ok\) return refuse\("not_allowed"\);\n/, name);
    assert.ok(body.indexOf("safeParse(input)") > body.indexOf("authorizeAction("), name);
  }
});

test("an undo needs the unlock window before the file changes", () => {
  const body = actions.get("undoMediaMoveItemAction")!;
  assert.ok(body.indexOf("requireStepUp(") > 0 && body.indexOf("requireStepUp(") < body.indexOf("undoItem("));
});

test("every save that can hold a file address corrects moved files before it validates", () => {
  const saves: Record<string, number> = { "./blog.ts": 2, "./content.ts": 2, "./works.ts": 6, "./chatbot.ts": 2, "./account.ts": 1, "../settings/service.ts": 1 };
  for (const [path, count] of Object.entries(saves)) assert.equal(read(path).split("await correctLateSave(").length - 1, count, path);
});

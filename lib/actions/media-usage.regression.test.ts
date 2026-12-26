import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { LIMITS } from "@/lib/auth/kit-config";

// Source-order rule, as in ai-credentials.regression.test.ts: an action needs a
// request and a session, so its order is checked in the source.
const source = readFileSync(new URL("./media-usage.ts", import.meta.url), "utf8");
const actions = [...source.matchAll(/export async function (\w+)\([\s\S]*?\n\}\n/g)];

test("Measure now checks manageMediaAccounts first, then the rate limit, then measures", () => {
  assert.deepEqual(actions.map(([, name]) => name), ["measureMediaAccountAction"]);
  const body = actions[0]![0];
  assert.match(body, /\{\n {2}const auth = await authorizeAction\("manageMediaAccounts"\);\n {2}if \(!auth\.ok\) return /);
  const order = ["authorizeAction(", 'limit("media:measure:user"', "measureAccount("].map((call) => body.indexOf(call));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
});

test("one person's measuring stays far below Cloudinary's 500 calls an hour", () => {
  assert.ok(LIMITS["media:measure:user"].max * (3600 / LIMITS["media:measure:user"].windowSeconds) <= 50);
});

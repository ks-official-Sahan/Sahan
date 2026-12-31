import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { unlessDatabaseDown } from "./database-down";

const down = () => "down";

test("Neon over its quota gives an answer instead of a crash", async () => {
  // The error production logged on 2026-12-31.
  const quota = Object.assign(new Error("Database error. Code: `53000`. Message: `Your account or project has exceeded the quota. Upgrade your plan to increase limits.`"), { code: "P2039" });
  assert.equal(await unlessDatabaseDown(() => Promise.reject(quota), down), "down");
  assert.equal(await unlessDatabaseDown(async () => "ok", down), "ok");
});

test("a redirect and an ordinary error are thrown on", async () => {
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/admin;303;" });
  await assert.rejects(unlessDatabaseDown(() => Promise.reject(redirect), down), redirect);
  await assert.rejects(unlessDatabaseDown(() => Promise.reject(new Error("bug")), down), /bug/);
});

test("every sign-in action answers when the database is down", () => {
  const source = readFileSync("lib/actions/auth.ts", "utf8");
  const actions = source.split(/^export async function /m).slice(1).filter((body) => !body.startsWith("signOutAction"));
  assert.equal(actions.length, 8);
  for (const body of actions) assert.match(body, /return unlessDatabaseDown\(/, body.slice(0, 40));
});

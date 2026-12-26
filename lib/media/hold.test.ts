import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AccountGoneError, holdAccount } from "./hold";
import type { MediaAccount } from "./registry";

const account = (source: MediaAccount["source"]) => ({ id: "a", source }) as MediaAccount;
const tx = (exists: boolean) => {
  const asked: string[] = [];
  return { asked, mediaAccounts: { hold: async (id: string) => (asked.push(id), exists) } };
};

test("a panel account is held until the file is saved; one that is gone stops the save", async () => {
  const there = tx(true);
  await holdAccount(there, account("panel"));
  assert.deepEqual(there.asked, ["a"]);
  await assert.rejects(holdAccount(tx(false), account("panel")), AccountGoneError);
});

test("an environment account cannot be removed in the panel, so nothing is asked", async () => {
  const gone = tx(false);
  await holdAccount(gone, account("environment"));
  assert.deepEqual(gone.asked, []);
});

test("every media row is created after its account is held, in the same transaction", () => {
  const source = readFileSync(new URL("./service.ts", import.meta.url), "utf8");
  const transactions = source.split("withTx(async (tx) => {").slice(1).filter((body) => body.includes("tx.media.create("));
  assert.equal(transactions.length, 2);
  for (const body of transactions) assert.ok(body.trimStart().startsWith("await holdAccount(tx, account);"));
});

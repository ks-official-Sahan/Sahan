import assert from "node:assert/strict";
import { test } from "node:test";

import type { AuditEvent } from "@sahan-sac/auth-kit";

import type { UploadChainType } from "@/lib/data/media-upload-chains";

import { appendToMainUploadChain, MAX_CHAIN_ACCOUNTS, saveUploadChain, type ChainDeps } from "./chains";

const actor = { id: "u1", email: "owner@example.com", role: "SUPER_ADMIN", sid: "s1" };

/** A store of saved chains; `accounts` are the ids that exist. */
function fake(chains: Partial<Record<UploadChainType, string[]>> = {}, change: Partial<ChainDeps> = {}) {
  const calls: string[] = [];
  const events: AuditEvent[] = [];
  const same = (a: string[] | null, b: string[] | null) => JSON.stringify(a) === JSON.stringify(b);
  const deps: ChainDeps = {
    requireStepUp: async () => {
      calls.push("step-up");
      return { ok: true };
    },
    transaction: async (fn) => {
      calls.push("transaction");
      return fn({
        accountIds: async () => ["a", "b", "c"],
        replace: async (type, expected, accountIds) => {
          if (!same(chains[type] ?? null, expected)) return false;
          if (accountIds) chains[type] = accountIds;
          else delete chains[type];
          return true;
        },
        audit: async (event) => {
          events.push(event);
        },
      });
    },
    dropAccounts: () => {
      calls.push("drop");
    },
    ...change,
  };
  return { deps, chains, calls, events };
}

test("saves a type's chain, audits it and drops the kept copy", async () => {
  const { deps, chains, calls, events } = fake({ main: ["a", "b"] });
  assert.deepEqual(await saveUploadChain({ actor, type: "main", accountIds: ["b", "a", "c"], expected: ["a", "b"] }, deps), { ok: true });
  assert.deepEqual(chains.main, ["b", "a", "c"]);
  assert.deepEqual(calls, ["step-up", "transaction", "drop"]);
  assert.deepEqual(events, [
    { action: "media.chain.saved", actor: { id: "u1", email: "owner@example.com", role: "SUPER_ADMIN" }, entityType: "MediaUploadChain", entityId: "main", before: { accountIds: ["a", "b"] }, after: { accountIds: ["b", "a", "c"] } },
  ]);
});

test("returns a type to the Main upload chain", async () => {
  const { deps, chains, events } = fake({ main: ["a"], video: ["b"] });
  assert.deepEqual(await saveUploadChain({ actor, type: "video", accountIds: null, expected: ["b"] }, deps), { ok: true });
  assert.deepEqual(chains, { main: ["a"] });
  assert.equal(events[0].action, "media.chain.reset");
});

test("a closed step-up window reads and writes nothing", async () => {
  const { deps, calls } = fake({}, { requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  assert.deepEqual(await saveUploadChain({ actor, type: "main", accountIds: ["a"], expected: null }, deps), { ok: false, error: "step_up_needed" });
  assert.deepEqual(calls, []);
});

test("a chain someone else changed meanwhile is not overwritten", async () => {
  const { deps, chains, calls, events } = fake({ main: ["c"] });
  assert.deepEqual(await saveUploadChain({ actor, type: "main", accountIds: ["a"], expected: ["a", "b"] }, deps), { ok: false, error: "stale" });
  assert.deepEqual(await saveUploadChain({ actor, type: "main", accountIds: ["a"], expected: null }, deps), { ok: false, error: "stale" });
  assert.deepEqual(chains.main, ["c"]);
  assert.deepEqual(events, []);
  assert.ok(!calls.includes("drop"));
});

test("refuses unknown accounts, duplicates, an empty or endless list, and removing the Main upload chain", async () => {
  const cases: Array<[UploadChainType, string[] | null, string]> = [
    ["main", ["a", "gone"], "unknown_account"],
    ["main", ["a", "a"], "duplicate"],
    ["image", [], "empty"],
    ["image", Array.from({ length: MAX_CHAIN_ACCOUNTS + 1 }, (_, index) => `x${index}`), "too_long"],
    ["main", null, "invalid"],
  ];
  for (const [type, accountIds, error] of cases) {
    const { deps, events } = fake({ main: ["a"] });
    assert.deepEqual(await saveUploadChain({ actor, type, accountIds, expected: type === "main" ? ["a"] : null }, deps), { ok: false, error });
    assert.deepEqual(events, []);
  }
});

/** The part of the transaction the append uses. */
function fakeTx(appended: boolean) {
  const rows: unknown[] = [];
  const asked: unknown[][] = [];
  const tx = {
    mediaUploadChains: {
      append: async (...args: unknown[]) => {
        asked.push(args);
        return appended;
      },
    },
    audit: {
      create: async (row: unknown) => {
        rows.push(row);
      },
    },
  };
  return { tx: tx as unknown as Parameters<typeof appendToMainUploadChain>[0], rows, asked };
}

test("a new account joins the end of the Main upload chain, audited in the same transaction", async () => {
  const { tx, rows, asked } = fakeTx(true);
  assert.equal(await appendToMainUploadChain(tx, "a", actor), true);
  assert.deepEqual(asked, [["main", "a", "u1"]]);
  assert.equal((rows[0] as { action: string }).action, "media.chain.appended");
});

test("nothing is audited when no Main upload chain is saved or it holds the account already", async () => {
  const { tx, rows } = fakeTx(false);
  assert.equal(await appendToMainUploadChain(tx, "a", actor), false);
  assert.deepEqual(rows, []);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import type { TrashEntity } from "@/lib/trash/policy";

import type { DbClient } from "./client";
import { trashRepo } from "./trash";

// A fake client that filters, sorts and limits like the database does, so the
// limit is proven to apply after the kind filter. The tests never touch a database.

type Row = { id: string; entityType: TrashEntity; deletedAt: Date };
type FindArgs = { where?: { entityType?: { in: string[] } }; take: number };

function fakeTrash(rows: Row[]) {
  const calls: FindArgs[] = [];
  const client = {
    trashItem: {
      findMany: async (args: FindArgs) => {
        calls.push(args);
        const kinds = args.where?.entityType?.in;
        return rows
          .filter((row) => !kinds || kinds.includes(row.entityType))
          .sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime())
          .slice(0, args.take);
      },
    },
  };
  return { calls, repo: trashRepo(client as unknown as DbClient) };
}

// 250 Posts deleted after the three Media items, so Posts fill any newest-first limit.
const media: Row[] = ["m1", "m2", "m3"].map((id, i) => ({ id, entityType: "MediaAsset", deletedAt: new Date(Date.UTC(2026, 0, 1) + i * 1000) }));
const posts: Row[] = Array.from({ length: 250 }, (_, i) => ({ id: `p${i}`, entityType: "Post", deletedAt: new Date(Date.UTC(2026, 1, 1) + i * 1000) }));

test("list: a permitted kind is returned even when 200+ newer items of other kinds exist", async () => {
  const { calls, repo } = fakeTrash([...media, ...posts]);
  const items = await repo.list(200, ["MediaAsset"]);

  assert.deepEqual(items.map((item) => item.id), ["m3", "m2", "m1"]);
  assert.equal(calls.length, 1, "one query for the permitted kinds");
  assert.deepEqual(calls[0].where, { entityType: { in: ["MediaAsset"] } });
  assert.equal(calls[0].take, 200);
});

test("list: no permitted kinds returns an empty list without querying", async () => {
  const { calls, repo } = fakeTrash([...media, ...posts]);
  assert.deepEqual(await repo.list(200, []), []);
  assert.equal(calls.length, 0);
});

test("list: omitted kinds means all kinds, newest first, limited", async () => {
  const { calls, repo } = fakeTrash([...media, ...posts]);
  const items = await repo.list(200);

  assert.equal(items.length, 200);
  assert.equal(items[0].id, "p249");
  assert.equal(calls[0].where, undefined);
});

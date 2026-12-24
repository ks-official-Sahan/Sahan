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

/** A database of plain rows for one post, enough to move it to the trash and back. */
function fakePosts(session: Record<string, unknown> | null, topics: string[] = []) {
  const created: Record<string, unknown[]> = { post: [], session: [], sections: [] };
  const client = {
    post: {
      findMany: async () => [{ id: "p1", title: "Post", authorId: null, coverMediaId: null, revisions: [], slugRedirects: [] }],
      create: async ({ data }: { data: unknown }) => void created.post.push(data),
    },
    blogWritingSession: {
      findMany: async () => (session ? [session] : []),
      create: async ({ data }: { data: unknown }) => void created.session.push(data),
    },
    blogWritingSection: { createMany: async ({ data }: { data: unknown[] }) => void created.sections.push(...data) },
    blogTopic: { findFirst: async ({ where }: { where: { id: string } }) => (topics.includes(where.id) ? { id: where.id } : null) },
  };
  return { created, repo: trashRepo(client as unknown as DbClient) };
}

test("a restored post gets its writing session back, without a claim or a topic that is gone", async () => {
  const section = { id: "a", sessionId: "s", position: 0, heading: "H", html: "<p>x</p>", state: "done", updatedAt: new Date("2026-12-24T00:00:00Z") };
  const sources = [{ kind: "privateRepository", id: "1" }];
  const { created, repo } = fakePosts({ id: "s", postId: "p1", topicId: "gone", model: null, sources, claimToken: "t", claimedSectionId: "a", claimUntil: new Date(), sections: [section] });
  const [snapshot] = await repo.snapshotPosts(["p1"]);
  await repo.restore("Post", JSON.parse(JSON.stringify(snapshot!.data)));

  assert.equal(created.post.length, 1);
  const [session] = created.session as Array<Record<string, unknown>>;
  assert.deepEqual([session!.postId, session!.topicId, session!.claimToken, session!.claimedSectionId, session!.claimUntil], ["p1", null, null, null, null]);
  assert.deepEqual(session!.sources, sources);
  assert.deepEqual(created.sections, [section]);
});

test("a post without a writing session, or trashed before sessions were kept, still restores", async () => {
  const { created, repo } = fakePosts(null);
  const [snapshot] = await repo.snapshotPosts(["p1"]);
  await repo.restore("Post", snapshot!.data);
  await repo.restore("Post", { post: (snapshot!.data as { post: unknown }).post });
  assert.equal(created.post.length, 2);
  assert.equal(created.session.length, 0);
});

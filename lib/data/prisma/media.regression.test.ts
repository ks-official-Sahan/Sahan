import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "./client";
import { mediaRepo } from "./media";

// Regression tests for the media repo query shape. A recording fake stands in
// for the Prisma client; no database is touched.

function recordingClient() {
  const calls: { where: unknown }[] = [];
  const client = {
    mediaAsset: {
      async findMany(args: { where: unknown }) {
        calls.push({ where: args.where });
        return [];
      },
    },
  };
  return { calls, repo: mediaRepo(client as unknown as DbClient) };
}

// Regression 30089ae: legacy tags kept their casing, so a search for "Legacy Tag"
// missed them; the search must match the term as typed as well as normalized.
test("media search matches tags saved before normalization, in their original casing", async () => {
  const { calls, repo } = recordingClient();
  await repo.listPage({ query: " Legacy Tag ", take: 10 } as never);
  const where = calls[0].where as { OR: { tags?: { hasSome: string[] } }[] };
  const tagClause = where.OR.find((clause) => clause.tags !== undefined);
  assert.ok(tagClause, "search must include a tags clause");
  assert.deepEqual([...tagClause.tags!.hasSome].sort(), ["Legacy Tag", "legacy tag"]);
});

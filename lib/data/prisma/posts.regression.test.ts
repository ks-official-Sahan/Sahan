import assert from "node:assert/strict";
import { test } from "node:test";

import { postRepo } from "./posts";

// Regression 1bdc235: Prisma cannot escape LIKE wildcards, so a slug prefix
// containing `_` or `%` matched unrelated slugs. The repo must keep true prefixes only.
test("slugsStartingWith drops rows that only match a wildcard in the prefix", async () => {
  const client = {
    post: {
      findMany: async () => [{ slug: "a_b" }, { slug: "axb" }, { slug: "a_c" }, { slug: "100%" }, { slug: "1000" }],
    },
  };
  const repo = postRepo(client as never);
  assert.deepEqual(await repo.slugsStartingWith("a_"), ["a_b", "a_c"]);
  assert.deepEqual(await repo.slugsStartingWith("100%"), ["100%"]);
});

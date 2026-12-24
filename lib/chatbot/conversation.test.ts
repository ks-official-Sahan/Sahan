import assert from "node:assert/strict";
import { test } from "node:test";

import { chatRepo } from "@/lib/data/prisma/chat";
import type { DbClient } from "@/lib/data/prisma/client";

import { readReplySources } from "./conversation";

test("a stored source becomes a link only when its address is safe", () => {
  assert.deepEqual(
    readReplySources([
      { title: "Work", url: "/works/a" },
      { title: "Site", url: "https://example.com/a" },
      { title: "Script", url: "javascript:alert(1)" },
      { title: "Data", url: "data:text/html,x" },
      { title: "Other host", url: "//evil.example" },
      { title: "No address" },
      { url: "/untitled" },
    ]),
    [
      { title: "Work", href: "/works/a" },
      { title: "Site", href: "https://example.com/a" },
      { title: "Script", href: null },
      { title: "Data", href: null },
      { title: "Other host", href: null },
      { title: "No address", href: null },
      { title: "/untitled", href: "/untitled" },
    ],
  );
});

test("missing or malformed sources show nothing", () => {
  for (const value of [null, undefined, "x", {}, [null, 1, "x", {}, { url: "javascript:x" }]]) assert.deepEqual(readReplySources(value), []);
});

test("only an assistant reply can be rated", async () => {
  const calls: { where: unknown; data: { rating: number } }[] = [];
  let count = 1;
  const client = { chatMessage: { updateMany: async (args: (typeof calls)[number]) => (calls.push(args), { count }) } } as unknown as DbClient;
  assert.equal(await chatRepo(client).rateReply("m1", -1), true);
  assert.deepEqual(calls[0].where, { id: "m1", role: "assistant" });
  assert.equal(calls[0].data.rating, -1);
  count = 0;
  assert.equal(await chatRepo(client).rateReply("m2", 1), false);
});

test("the list filters look at assistant replies only, and no filter reads every conversation", async () => {
  const wheres: unknown[] = [];
  const client = { chatSession: { findMany: async (args: { where?: unknown }) => (wheres.push(args.where), []) } } as unknown as DbClient;
  const repo = chatRepo(client);
  await repo.listSessions({ limit: 1, offset: 0 });
  await repo.listSessions({ limit: 1, offset: 0, filter: "unanswered" });
  await repo.listSessions({ limit: 1, offset: 0, filter: "badly-rated" });
  assert.deepEqual(wheres, [
    undefined,
    { messages: { some: { role: "assistant", answered: false } } },
    { messages: { some: { role: "assistant", rating: -1 } } },
  ]);
});

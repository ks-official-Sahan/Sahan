import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import type { AuditEvent } from "@/lib/admin/audit";
import type { BlogTopicRow } from "@/lib/data/blog-topics";
import type { NewPost } from "@/lib/data/posts";
import type { WritingSessionRow } from "@/lib/data/writing";

import { createTopicDraft, type DraftTx } from "./draft";

// Nothing in the Topic queue can publish or schedule a post: what it creates
// is a draft without dates, and its code never names a way to change that.

const NOW = new Date("2026-12-23T10:00:00Z");
const TOPIC: BlogTopicRow = {
  id: "cmtopic123456", title: "Race conditions", notes: "", sources: [], length: "Long", tone: "Casual", position: 0, state: "writing",
  error: null, postId: null, startedAt: NOW, createdById: "author", sessionId: "s1", sectionsDone: 2, sectionsTotal: 2,
};
const SESSION = {
  id: "s1",
  sections: [
    { heading: "One", html: "<h2>One</h2>\n<p>First.</p>\n" },
    { heading: "Two", html: "<h2>Two</h2>\n<p>Second.</p>\n<script>alert(1)</script>" },
  ],
} as unknown as WritingSessionRow;

function world({ taken = [] as string[], finishes = true, author = true } = {}) {
  const created: NewPost[] = [];
  const audits: AuditEvent[] = [];
  const linked: unknown[] = [];
  let rolledBack = false;
  /** Any method that is not listed throws, so a call that changes a post's status would fail the test. */
  const only = <T extends object>(name: string, methods: T): T =>
    new Proxy(methods, {
      get(target, key) {
        if (key in target) return target[key as keyof T];
        throw new Error(`The queue called ${name}.${String(key)}`);
      },
    });
  const tx = {
    posts: only("posts", {
      idBySlug: async (slug: string) => (taken.includes(slug) ? "other" : null),
      create: async (input: NewPost) => (created.push(input), { ...input, id: "p1" }),
      releaseSlug: async () => undefined,
    }),
    users: only("users", { findRef: async (id: string) => (author ? { id } : null) }),
    media: only("media", { clearUsage: async () => undefined, findMany: async () => [], recordUsages: async () => undefined }),
    writing: only("writing", { setPost: async (...args: unknown[]) => void linked.push(args) }),
    blogTopics: only("blogTopics", { finish: async () => finishes }),
    audit: {},
  } as unknown as DraftTx;
  const deps = {
    async withTx<T>(fn: (each: DraftTx) => Promise<T>): Promise<T> {
      try {
        return await fn(tx);
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    },
    audit: async (event: AuditEvent) => void audits.push(event),
  };
  return { created, audits, linked, deps, rolledBack: () => rolledBack };
}

test("a finished topic becomes a draft with no dates, marked as from the queue", async () => {
  const { created, audits, linked, deps } = world();
  assert.equal(await createTopicDraft(TOPIC, SESSION, null, deps), "p1");
  const [post] = created;
  assert.equal(created.length, 1);
  assert.equal(post!.status, "DRAFT");
  assert.equal(post!.publishAt, null);
  assert.equal(post!.publishedAt, null);
  assert.equal(post!.fromQueue, true);
  assert.equal(post!.generatedByAI, true);
  assert.equal(post!.authorId, "author");
  assert.match(post!.content, /One[\s\S]*First\.[\s\S]*Two[\s\S]*Second\./);
  assert.doesNotMatch(post!.content, /<script/);
  assert.deepEqual(linked, [["s1", "p1"]]);
  assert.deepEqual(audits.map((event) => event.action), ["post.created"]);
});

test("it stays a draft for someone who may publish", async () => {
  const { created, deps } = world();
  await createTopicDraft(TOPIC, SESSION, { id: "owner", email: "owner@example.com", role: "SUPER_ADMIN" }, deps);
  assert.equal(created[0]!.status, "DRAFT");
  assert.equal(created[0]!.authorId, "owner");
});

test("a topic another request finished rolls the second draft back", async () => {
  const { deps, rolledBack, audits } = world({ finishes: false });
  assert.equal(await createTopicDraft(TOPIC, SESSION, null, deps), null);
  assert.equal(rolledBack(), true);
  assert.deepEqual(audits, []);
});

test("a taken slug gets the topic's own ending, and a deleted author is left out", async () => {
  const { created, deps } = world({ taken: ["race-conditions"], author: false });
  await createTopicDraft(TOPIC, SESSION, null, deps);
  assert.equal(created[0]!.slug, "race-conditions-123456");
  assert.equal(created[0]!.authorId, null);
});

test("no file of the queue names a way to publish or schedule a post", () => {
  // Every file under these folders, so what the daily schedule adds is checked too.
  const folders = ["lib/blog/topics", "app/api/admin/ai/topics", "app/admin/(panel)/ai/topics", "components/admin/blog/topics", "app/api/cron/blog-topics"];
  const files = [
    "lib/actions/blog-topics.ts",
    "lib/actions/blog-schedule.ts",
    "lib/data/prisma/blog-topics.ts",
    ...folders.flatMap((folder) =>
      readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
        .map((name) => `${folder}/${name}`),
    ),
  ];
  for (const file of ["lib/blog/topics/draft.ts", "lib/blog/topics/schedule.ts", "app/api/cron/blog-topics/step/route.ts"]) assert.ok(files.includes(file), file);
  const forbidden = [
    /["'`](?:PUBLISHED|SCHEDULED)["'`]/,
    /\bpublish(?:ed)?At\b(?!: null)/,
    /posts\.(?:update|updateMany|updateIfUnchanged|createMany)\b/,
    /\bpost\.(?:update|updateMany|upsert)\b/,
    /@\/lib\/actions\/blog["']/,
    /\b(?:setPostStatusAction|bulkPostStatusAction|createPostAction|applyStatus|resolveCreateStatus)\b/,
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const pattern of forbidden) assert.doesNotMatch(source, pattern, file);
  }
});

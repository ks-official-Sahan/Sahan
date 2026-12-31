import assert from "node:assert/strict";
import { test } from "node:test";

import { partHash } from "@sahan-sac/chat-kit/parts";
import { matchesQuestion } from "@sahan-sac/chat-kit/retrieve";

import { Experience } from "@/contents/experience";
import { Projects } from "@/contents/projects";
import { findParts } from "@/lib/chatbot/find-parts";
import { knowledgeText } from "@/lib/chatbot/knowledge";
import { KNOWLEDGE_KINDS, type KnowledgeKind, type KnowledgeOriginal, type KnowledgePartRow } from "@/lib/data/knowledge";

import { fillKnowledgeOnce, knowledgeRebuildJob } from "./job";
import type { ExternalData } from "./originals";
import { rebuildKnowledge, SERVICE_SUMMARY, syncKnowledge, type SyncRepos } from "./sync";

const PRIVATE = "PRIVATE-MARKER";
const SECRET = ["ghp", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("_");
const AT = new Date("2026-01-01T00:00:00Z");

type Row = Record<string, unknown> & { id: string };

const work = (id: string, over: object = {}): Row => ({
  id, slug: id, title: `Work ${id}`, tagline: "A tagline", description: "About it", role: "Lead", organization: "Org", organizationUrl: null, category: "freelance", status: "live",
  platforms: ["web"], tech: ["Next.js"], year: "2026", links: [], image: null, gallery: [], featured: false, published: true, sortOrder: 0, createdAt: AT, updatedAt: AT,
  internalNote: PRIVATE, ...over,
});
const post = (id: string, over: object = {}): Row => ({
  id, slug: id, title: `Post ${id}`, excerpt: `Excerpt ${id}`, autoExcerpt: "", content: PRIVATE, contentHtml: PRIVATE, contentText: PRIVATE, status: "PUBLISHED", publishAt: null, publishedAt: AT, noindex: false, authorId: PRIVATE, ...over,
});
const training = (id: string, over: object = {}): Row => ({ id, category: PRIVATE, question: `Question ${id}?`, answer: `Answer ${id}.`, priority: 0, isActive: true, createdById: PRIVATE, createdAt: AT, updatedAt: AT, ...over });
const service = (id: string, name: string) => ({ id, key: id, iconKey: "code", name, description: `${name} text`, done: null, published: true, sortOrder: 0, groupId: "g", internalNote: PRIVATE });
const feedback = (id: string): Row => ({ id, name: "Client", roleLine: "CEO", message: `Great work ${id}`, rating: 5, avatarUrl: null, featured: false, email: `${PRIVATE}@example.com`, serviceGroup: null, createdAt: AT });

/** The repositories a sync uses, over arrays. The Knowledge keeps the contract of lib/data/knowledge.ts. */
function fake(data: { works?: Row[]; experience?: Row[]; posts?: Row[]; training?: Row[]; services?: ReturnType<typeof service>[]; feedback?: Row[]; blocks?: Record<string, Array<{ sectionSlug: string; data: unknown }>> } = {}) {
  const parts = new Map<string, KnowledgePartRow & { hash: string }>();
  const decisions: Array<{ kind: KnowledgeKind; refId: string; included: boolean }> = [];
  const log: string[] = [];
  const pick = (ids?: readonly string[]) => (row: { refId: string }) => !ids || ids.includes(row.refId);
  const repos = {
    projects: { listPublished: async () => (data.works ?? []).filter((row) => row.published) },
    experiences: { listPublished: async () => data.experience ?? [] },
    skillGroups: { listPublished: async () => [] },
    serviceGroups: { listPublished: async () => (data.services?.length ? [{ id: "g", name: "Web", sortOrder: 0, services: data.services }] : []) },
    posts: {
      findMany: async (ids: string[]) => (data.posts ?? []).filter((row) => ids.includes(row.id)),
      listPublishedPage: async () => (data.posts ?? []).filter((row) => row.status === "PUBLISHED" && !row.noindex),
    },
    feedback: { listPublic: async () => data.feedback ?? [] },
    contentBlocks: { listPageData: async (page: string) => (data.blocks?.[page] ?? []).map((row) => ({ status: "PUBLISHED", ...row })) },
    chatTraining: { findMany: async (ids: readonly string[]) => (data.training ?? []).filter((row) => ids.includes(row.id)), list: async () => (data.training ?? []).filter((row) => row.isActive) },
    knowledge: {
      lock: async (kind: string) => void log.push(`lock ${kind}`),
      decisions: async (kind: string, ids?: readonly string[]) => decisions.filter((row) => row.kind === kind).filter(pick(ids)),
      states: async (kind: string, ids?: readonly string[]) => [...parts.values()].filter((row) => row.kind === kind).filter(pick(ids)),
      async replace(kind: KnowledgeKind, originals: readonly KnowledgeOriginal[]) {
        for (const { refId, parts: next } of originals) {
          log.push(`replace ${kind} ${refId}`);
          await this.remove(kind, [refId]);
          for (const part of next) parts.set(`${kind}:${refId}:${part.part}`, { id: `${kind}:${refId}:${part.part}`, kind, refId, updatedAt: AT, ...part });
        }
      },
      async remove(kind: string, ids: readonly string[]) {
        for (const [key, row] of parts) if (row.kind === kind && ids.includes(row.refId)) parts.delete(key);
      },
      all: async () =>
        [...parts.values()].filter((row) => !row.blockedReason).sort((a, b) => Number(b.core) - Number(a.core) || KNOWLEDGE_KINDS.indexOf(a.kind) - KNOWLEDGE_KINDS.indexOf(b.kind)),
    },
  };
  const tx = repos as unknown as SyncRepos;
  return { tx, parts, decisions, log, data, rows: (kind: KnowledgeKind) => [...parts.values()].filter((row) => row.kind === kind) };
}

const github = (repos: object[]) => ({ github: { snapshot: { repos }, settings: { show: true, repos: {}, hidden: [], featured: [] } } }) as unknown as ExternalData;

test("publishing, editing, unpublishing and deleting a Work change its parts, and only its own", async () => {
  const state = fake({ works: [work("a"), work("b")] });
  assert.equal(await syncKnowledge(state.tx, "work"), 2);

  state.data.works![0] = work("a", { title: "Renamed" });
  assert.equal(await syncKnowledge(state.tx, "work", ["a"]), 1);
  assert.deepEqual(state.rows("work").map((row) => row.title).sort(), ["Renamed", "Work b"]);
  assert.ok(state.rows("work").every((row) => row.url === `/works/${row.refId}`));

  state.data.works![0] = work("a", { published: false });
  assert.equal(await syncKnowledge(state.tx, "work", ["a"]), 1);
  assert.deepEqual(state.rows("work").map((row) => row.refId), ["b"]);

  state.data.works = [];
  await syncKnowledge(state.tx, "work", ["b"]);
  assert.equal(state.rows("work").length, 0);
});

test("a sync that finds nothing different writes nothing, and locks before it reads", async () => {
  const state = fake({ works: [work("a")] });
  await syncKnowledge(state.tx, "work");
  assert.deepEqual(state.log, ["lock work", "replace work a"]);
  assert.equal(await syncKnowledge(state.tx, "work"), 0);
  assert.deepEqual(state.log, ["lock work", "replace work a", "lock work"]);
});

test("a private field of any original never reaches the Knowledge", async () => {
  const state = fake({ works: [work("a")], posts: [post("p")], training: [training("t")], services: [service("s", "Websites")], feedback: [feedback("f")] });
  state.decisions.push({ kind: "feedback", refId: "f", included: true });
  for (const kind of ["work", "post", "training", "service", "feedback"] as const) {
    await syncKnowledge(state.tx, kind);
    assert.ok(state.rows(kind).length > 0, kind);
  }
  assert.equal(JSON.stringify([...state.parts.values()]).includes(PRIVATE), false);
});

test("a post gives its title, excerpt and link, only while published and open to search engines", async () => {
  const state = fake({ posts: [post("p"), post("draft", { status: "DRAFT" }), post("hidden", { noindex: true })] });
  await syncKnowledge(state.tx, "post", ["p", "draft", "hidden"]);
  assert.deepEqual(state.rows("post").map((row) => [row.refId, row.url]), [["p", "/updates/p"]]);
  assert.match(state.rows("post")[0].text, /Excerpt p/);
});

test("an inactive Training entry leaves the Knowledge", async () => {
  const state = fake({ training: [training("t")] });
  await syncKnowledge(state.tx, "training", ["t"]);
  assert.match(state.rows("training")[0].text, /Answer t\./);
  state.data.training = [training("t", { isActive: false })];
  await syncKnowledge(state.tx, "training", ["t"]);
  assert.equal(state.rows("training").length, 0);
});

test("a decision wins over the default, both ways", async () => {
  const state = fake({ works: [work("a"), work("b")], feedback: [feedback("f"), feedback("g")] });
  await syncKnowledge(state.tx, "feedback");
  assert.equal(state.rows("feedback").length, 0);
  state.decisions.push({ kind: "work", refId: "a", included: false }, { kind: "feedback", refId: "f", included: true });
  await syncKnowledge(state.tx, "work");
  await syncKnowledge(state.tx, "feedback");
  assert.deepEqual([...state.rows("work"), ...state.rows("feedback")].map((row) => row.refId), ["b", "f"]);
});

test("a repository joins when selected and leaves when it becomes private", async () => {
  const repo = { id: 1, name: "tool", url: "https://github.com/o/tool", description: "A tool", language: "TypeScript", topics: [], isPrivate: false, isFork: false, isArchived: false, stars: 0, forks: 0, updatedAt: "", pushedAt: "" };
  const state = fake();
  state.decisions.push({ kind: "repository", refId: "1", included: true });
  await syncKnowledge(state.tx, "repository", undefined, github([repo]));
  assert.deepEqual(state.rows("repository").map((row) => row.url), ["https://github.com/o/tool"]);
  await syncKnowledge(state.tx, "repository", undefined, github([{ ...repo, isPrivate: true }]));
  assert.equal(state.rows("repository").length, 0);
});

test("a kind that needs GitHub is refused without its data, so nothing is removed by mistake", async () => {
  const state = fake();
  await assert.rejects(syncKnowledge(state.tx, "repository"), /loadExternal/);
});

test("the services summary is core and lists what is included and usable", async () => {
  const state = fake({ services: [service("s", "Websites"), service("m", "Mobile apps"), service("x", `Keys ${SECRET}`)] });
  await syncKnowledge(state.tx, "service", ["s"]);
  const summary = () => state.rows("service").find((row) => row.refId === SERVICE_SUMMARY);
  assert.equal(summary()?.core, true);
  assert.equal(summary()?.text, "Web: Websites, Mobile apps");
  assert.ok(state.rows("service").find((row) => row.refId === "x")?.blockedReason);
  state.decisions.push({ kind: "service", refId: "m", included: false });
  await syncKnowledge(state.tx, "service", ["m"]);
  assert.equal(summary()?.text, "Web: Websites");
});

test("a page's published text replaces its default, and a secret in it is kept out with a reason", async () => {
  const state = fake({ blocks: { works: [{ sectionSlug: "hero", data: { description: "Fresh text" } }] } });
  await syncKnowledge(state.tx, "page", ["works", "not-a-page"]);
  assert.deepEqual(state.rows("page").map((row) => row.refId), ["works"]);
  assert.match(state.rows("page")[0].text, /Fresh text/);

  state.data.blocks = { works: [{ sectionSlug: "hero", data: { description: `Token ${SECRET}` } }] };
  await syncKnowledge(state.tx, "page", ["works"]);
  assert.equal(state.rows("page")[0].text, "");
  assert.ok(state.rows("page")[0].blockedReason);
});

const inTx = (state: ReturnType<typeof fake>) => (fn: (tx: SyncRepos) => Promise<number>) => fn(state.tx);
const noExternal = async (kind: KnowledgeKind): Promise<ExternalData> => {
  if (kind === "repository" || kind === "package") throw new Error("offline");
  return {};
};

test("rebuild corrects a difference, keeps the parts of a kind it could not read, and still marks the Knowledge as filled", async () => {
  const state = fake({ works: [work("a")] });
  await state.tx.knowledge.replace("work", [{ refId: "gone", parts: [{ part: 0, title: "Old", text: "Old", url: null, core: false, hash: partHash("Old", "Old"), blockedReason: null }] }]);
  await state.tx.knowledge.replace("package", [{ refId: "kit", parts: [{ part: 0, title: "Kit", text: "Kit", url: null, core: false, hash: partHash("Kit", "Kit"), blockedReason: null }] }]);
  const result = await rebuildKnowledge({ external: noExternal, inTx: inTx(state) });
  assert.deepEqual(result.failed.sort(), ["package", "repository"]);
  assert.deepEqual(state.rows("work").map((row) => row.refId), ["a"]);
  assert.equal(state.rows("package").length, 1);
  assert.equal(state.rows("owner").length, 1);
});

test("rebuild leaves the Knowledge unfilled when the site's own data could not be read", async () => {
  const state = fake();
  state.tx.projects.listPublished = async () => {
    throw new Error("database busy");
  };
  const result = await rebuildKnowledge({ external: noExternal, inTx: inTx(state) });
  assert.ok(result.failed.includes("work"));
  assert.equal(state.rows("owner").length, 0);
});

test("the first fill runs only while there is no owner part", async () => {
  let runs = 0;
  const run = async () => void (runs += 1);
  const client = (count: number) => ({ knowledge: { states: async () => Array.from({ length: count }, () => ({ refId: "site", part: 0, url: null, core: true, blockedReason: null, hash: "" })) } });
  await fillKnowledgeOnce(client(0), run);
  await fillKnowledgeOnce(client(1), run);
  assert.equal(runs, 1);
});

test("the daily check reports what it could not refresh and never throws", async () => {
  const noPrepare = async () => undefined;
  assert.deepEqual(await knowledgeRebuildJob(async () => ({ changed: 0, failed: ["package"] }), noPrepare), { changed: 0, error: "Knowledge not refreshed: package" });
  assert.deepEqual(await knowledgeRebuildJob(async () => { throw new TypeError("x"); }, noPrepare), { changed: 0, error: "TypeError" });
});

test("before the first fill the chatbot still knows the owner and where to look", async () => {
  const { text, matched } = knowledgeText({ parts: [], matched: false, search: "text", searchNote: null });
  assert.equal(matched, null, "an empty Knowledge says nothing about the question");
  assert.match(text, /Email:/);
  assert.match(text, /\/works/);
});

// The saved questions from before the search (#165). Then every part went with every
// question; now each question must bring the core and what it asks about.
test("the saved questions still get their facts", async () => {
  const works = Projects.map((item, index) => work(`w${index}`, { ...item, id: `w${index}`, image: null, gallery: [] }));
  const experience = Experience.map((item, index) => ({ companyUrl: null, location: null, ...item, id: `e${index}`, published: true, sortOrder: index, createdAt: AT, updatedAt: AT }) as Row);
  const posts = Array.from({ length: 10 }, (_, index) => post(`p${index}`));
  const entries = Array.from({ length: 10 }, (_, index) => training(`t${index}`));
  const state = fake({ works, experience, posts, training: entries });
  await rebuildKnowledge({ external: noExternal, inTx: inTx(state) });
  // Any shared word matches, as in the real search, whose ranking is tested in lib/data/prisma/knowledge.search.test.ts.
  const usable = [...state.parts.values()].filter((row) => !row.blockedReason);
  const reader = {
    core: async () => usable.filter((row) => row.core),
    search: async (words: string, limit: number) => usable.filter((row) => matchesQuestion(words, row)).slice(0, limit).map((row) => ({ ...row, rank: 1 })),
  };

  const facts = async (question: string) => knowledgeText(await findParts(question, [], reader, async () => ({ ok: false, note: "" }))).text;
  const has = (text: string, wanted: string[]) => wanted.every((fact) => text.includes(fact));

  for (const question of ["Who is Sahan and how can I reach him?", "What have you built?", "Tell me something unrelated"]) {
    assert.ok(has(await facts(question), ["Email:", "WhatsApp:", "Location:", "Current Position:"]), question);
  }
  const worked = await facts("Where have you worked?");
  assert.ok(has(worked, [Experience[0].role, Experience[0].company, Experience[0].period]));
  assert.ok(Experience.filter((item) => worked.includes(item.company)).length >= Math.min(3, Experience.length));
  // As many as fit; the core text points to /works for the rest.
  const built = await facts("What have you built?");
  assert.ok(Projects.filter((item) => has(built, [item.title, `/works/${item.slug}`])).length >= Math.min(5, Projects.length));
  const written = await facts("What do you write about?");
  assert.ok(posts.every((item) => has(written, [String(item.title), `/updates/${item.slug}`])));
  assert.match(await facts("Question t3?"), /Answer t3\./);
});

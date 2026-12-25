import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { KNOWLEDGE_KINDS, type KnowledgeKind, type KnowledgeOriginal, type KnowledgePartRow } from "@/lib/data/knowledge";

import type { ExternalData, SyncRepos } from "./sync";
import { SERVICE_SUMMARY } from "./sync";
import { isChoosableKind } from "./tags";
import { setTrainingSources } from "./training";

const SECRET = ["ghp", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("_");
const AT = new Date("2026-01-01T00:00:00Z");
type Row = Record<string, unknown> & { id: string };

const feedback = (id: string, message = `Great work ${id}`): Row => ({ id, name: "Client", roleLine: "CEO", message, rating: 5, avatarUrl: null, featured: false, serviceGroup: null, createdAt: AT });
const post = (id: string, over: object = {}): Row => ({ id, slug: id, title: `Post ${id}`, excerpt: "Short", autoExcerpt: "", contentHtml: "<p>x</p>", status: "PUBLISHED", noindex: false, publishAt: null, publishedAt: AT, ...over });

/** The repositories one change uses, over arrays. `feedback.listPublic` returns approved rows only, as the real one does. */
function fake(data: { feedback?: Row[]; posts?: Row[] } = {}) {
  const parts: Array<KnowledgePartRow & { hash: string }> = [];
  const decisions: Array<{ kind: KnowledgeKind; refId: string; included: boolean; userId?: string }> = [];
  const log: string[] = [];
  const has = (ids?: readonly string[]) => (row: { refId: string }) => !ids || ids.includes(row.refId);
  const remove = (kind: string, ids: readonly string[]) => {
    for (let at = parts.length - 1; at >= 0; at--) if (parts[at].kind === kind && ids.includes(parts[at].refId)) parts.splice(at, 1);
  };
  const tx = {
    posts: { findMany: async (ids: string[]) => (data.posts ?? []).filter((row) => ids.includes(row.id)) },
    feedback: { listPublic: async () => data.feedback ?? [] },
    knowledge: {
      lock: async (kind: string) => void log.push(`lock ${kind}`),
      states: async (kind: string, ids?: readonly string[]) => (log.push("states"), parts.filter((row) => row.kind === kind).filter(has(ids))),
      decisions: async (kind: string, ids?: readonly string[]) => decisions.filter((row) => row.kind === kind).filter(has(ids)),
      setIncluded: async ({ kind, refIds, included, userId }: { kind: KnowledgeKind; refIds: readonly string[]; included: boolean; userId: string }) => {
        log.push("setIncluded");
        for (const refId of refIds) {
          const at = decisions.findIndex((row) => row.kind === kind && row.refId === refId);
          if (at >= 0) decisions.splice(at, 1);
          decisions.push({ kind, refId, included, userId });
        }
      },
      replace: async (kind: KnowledgeKind, originals: readonly KnowledgeOriginal[]) => {
        for (const { refId, parts: next } of originals) {
          remove(kind, [refId]);
          for (const part of next) parts.push({ id: `${kind}:${refId}:${part.part}`, kind, refId, updatedAt: AT, ...part });
        }
      },
      remove: async (kind: string, ids: readonly string[]) => remove(kind, ids),
    },
  } as unknown as SyncRepos;
  return { tx, parts, decisions, log, data };
}

const repo = (id: number, over: object = {}) => ({ id, name: `repo-${id}`, description: "A tool", url: `https://github.com/x/repo-${id}`, isPrivate: false, isFork: false, isArchived: false, language: "TypeScript", topics: [], ...over });
const github = (repos: object[], settings: object = {}): ExternalData =>
  ({ github: { snapshot: { repos }, settings: { featured: [], hidden: [], shownPrivate: [], showPublicEvents: true, showPrivateEvents: false, ...settings } } }) as unknown as ExternalData;

test("adding approved Feedback stores the choice and its parts; removing it takes both away and leaves the original", async () => {
  const state = fake({ feedback: [feedback("a"), feedback("b")] });
  const added = await setTrainingSources(state.tx, { kind: "feedback", refIds: ["a"], included: true, userId: "u" });
  assert.deepEqual(added, { changed: ["a"], refused: [], blocked: [] });
  assert.deepEqual(state.parts.map((row) => row.refId), ["a"]);
  assert.deepEqual(state.decisions, [{ kind: "feedback", refId: "a", included: true, userId: "u" }]);
  assert.equal(state.log[0], "lock feedback");

  const removed = await setTrainingSources(state.tx, { kind: "feedback", refIds: ["a"], included: false, userId: "u" });
  assert.deepEqual(removed.changed, ["a"]);
  assert.equal(state.parts.length, 0);
  assert.equal(state.data.feedback?.length, 2);
});

test("a selection writes its choices once, whatever its size", async () => {
  const ids = Array.from({ length: 40 }, (_, index) => `f${index}`);
  const state = fake({ feedback: ids.map((id) => feedback(id)) });
  await setTrainingSources(state.tx, { kind: "feedback", refIds: ids, included: true, userId: "u" });
  assert.equal(state.parts.length, 40);
  assert.equal(state.log.filter((entry) => entry === "setIncluded").length, 1);
  assert.ok(state.log.filter((entry) => entry === "states").length <= 3);
});

test("items that are not public are refused and nothing is stored for them", async () => {
  const state = fake({ feedback: [feedback("approved")], posts: [post("draft", { status: "DRAFT" }), post("hidden", { noindex: true })] });
  const mixed = await setTrainingSources(state.tx, { kind: "feedback", refIds: ["approved", "pending"], included: true, userId: "u" });
  assert.deepEqual(mixed, { changed: ["approved"], refused: ["pending"], blocked: [] });
  const posts = await setTrainingSources(state.tx, { kind: "post", refIds: ["draft", "hidden"], included: true, userId: "u" });
  assert.deepEqual(posts, { changed: [], refused: ["draft", "hidden"], blocked: [] });
  assert.deepEqual(state.decisions.map((row) => row.refId), ["approved"]);
});

test("a private repository is refused, even one the GitHub feed shows", async () => {
  const state = fake();
  const external = github([repo(1), repo(2, { isPrivate: true }), repo(3)], { shownPrivate: [2], hidden: [3] });
  const change = await setTrainingSources(state.tx, { kind: "repository", refIds: ["1", "2", "3"], included: true, userId: "u" }, external);
  assert.deepEqual(change, { changed: ["1"], refused: ["2", "3"], blocked: [] });
  assert.deepEqual(state.parts.map((row) => row.refId), ["1"]);
});

test("a repository can be removed while GitHub does not answer", async () => {
  const state = fake();
  await setTrainingSources(state.tx, { kind: "repository", refIds: ["1"], included: true, userId: "u" }, github([repo(1)]));
  const change = await setTrainingSources(state.tx, { kind: "repository", refIds: ["1"], included: false, userId: "u" });
  assert.deepEqual(change.changed, ["1"]);
  assert.equal(state.parts.length, 0);
});

test("text that looks like a secret is reported as blocked and not kept", async () => {
  const state = fake({ feedback: [feedback("leak", `Use ${SECRET} to sign in`)] });
  const change = await setTrainingSources(state.tx, { kind: "feedback", refIds: ["leak"], included: true, userId: "u" });
  assert.deepEqual(change.blocked, ["leak"]);
  assert.ok(state.parts.every((row) => row.text === "" && row.blockedReason));
});

test("repeating a choice, or removing the services summary, changes nothing", async () => {
  const state = fake({ feedback: [feedback("a")] });
  await setTrainingSources(state.tx, { kind: "feedback", refIds: ["a", "a"], included: true, userId: "u" });
  assert.deepEqual((await setTrainingSources(state.tx, { kind: "feedback", refIds: ["a"], included: true, userId: "u" })).changed, []);
  assert.deepEqual(await setTrainingSources(state.tx, { kind: "service", refIds: [SERVICE_SUMMARY], included: false, userId: "u" }), { changed: [], refused: [], blocked: [] });
});

test("no kind exists for private items, so no role can choose one", () => {
  for (const kind of ["privateRepository", "unpublishedWork", "unpublishedPost", "lead", "adminNote", "sourceCode", "owner", "training", "", null]) assert.equal(isChoosableKind(kind), false, String(kind));
  assert.equal(KNOWLEDGE_KINDS.filter(isChoosableKind).length, KNOWLEDGE_KINDS.length - 2);
});

// A Server Action needs a request to run, so this reads its source.
test("the actions check the permission first, and a choice is audited inside the transaction", () => {
  const source = readFileSync(join(import.meta.dirname, "../../actions/training-sources.ts"), "utf8");
  const body = source.slice(source.indexOf("export async function setTrainingSourcesAction"));
  assert.match(body, /^[^\n]*\n  const auth = await authorizeAction\("manageChatbotTraining"\);\n  if \(!auth\.ok\) return fail/);
  assert.match(source, /refreshKnowledgeAction[^\n]*\n  const auth = await authorizeAction\("manageChatbotTraining"\);\n  if \(!auth\.ok\) return fail/);
  assert.match(body, /withTx\(async \(tx\) => \{\s+const result = await setTrainingSources\(tx,[\s\S]*?await auditMany\([\s\S]*?\n        tx\n      \);\s+return result;/);
});

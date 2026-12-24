import assert from "node:assert/strict";
import { test } from "node:test";

import type { AuditEvent } from "@/lib/admin/audit";
import type { Repos } from "@/lib/data";

import type { Proposal } from "./propose";
import { GROUPS_PER_RUN, READ_LIMIT, weeklyDrafts, type WeeklyDeps } from "./weekly";

interface Draft {
  id: string;
  groupKey: string;
  state: string;
  question: string;
  answer: string;
  askCount: number;
  dismissedCount: number | null;
}

/** Replies and drafts in memory, with the same claim and unique-key rules as the database. */
function world(questions: (string | null)[], options: { enabled?: boolean; propose?: (question: string) => Promise<Proposal>; now?: () => number } = {}) {
  const replies = questions.map((question, index) => ({ id: `r${index}`, person: `s${index}`, question, used: false }));
  const drafts: Draft[] = [];
  const audits: AuditEvent[] = [];
  const proposed: string[] = [];
  const chat = {
    unreviewedReplies: async (limit: number) => replies.filter((row) => !row.used).reverse().slice(0, limit).map(({ id, person, question }) => ({ id, person, question })),
    claimReviewed: async (ids: readonly string[]) =>
      replies.filter((row) => ids.includes(row.id) && !row.used).map((row) => {
        row.used = true;
        return row.id;
      }),
  };
  const draftAnswers = {
    listGroups: async () => drafts.map((row) => ({ ...row })),
    create: async (input: Omit<Draft, "id" | "state" | "dismissedCount">) => {
      if (drafts.some((row) => row.groupKey === input.groupKey)) return null;
      const row = { ...input, id: `d${drafts.length}`, state: "waiting", dismissedCount: null };
      drafts.push(row);
      return row;
    },
    addAsks: async (key: string, people: number) => {
      const row = drafts.find(({ groupKey }) => groupKey === key);
      return row ? Object.assign(row, { askCount: row.askCount + people }) : null;
    },
    reopen: async (id: string, input: Partial<Draft>) => Boolean(Object.assign(drafts.find((row) => row.id === id)!, input, { state: "waiting" })),
  };
  const knowledge = { all: async () => [{ kind: "skill", title: "React", text: "Next.js, SEO" }, { kind: "work", title: "Acme portal", text: "For Globex" }] };
  const repos = { chat, draftAnswers, knowledge } as unknown as Repos;
  const deps: WeeklyDeps = {
    enabled: async () => options.enabled ?? true,
    repos,
    withTx: (fn) => fn(repos),
    audit: async (event) => void audits.push(event),
    propose: async (question) => {
      proposed.push(question);
      return options.propose ? options.propose(question) : { ok: true, question, answer: "An answer." };
    },
    now: options.now,
  };
  const more = (...added: string[]) => added.forEach((question) => replies.push({ id: `r${replies.length}`, person: `s${replies.length}`, question, used: false }));
  return { replies, drafts, audits, proposed, deps, more };
}

test("switched off, it reads and changes nothing", async () => {
  const w = world(["Do you build mobile apps?"], { enabled: false });
  assert.deepEqual(await weeklyDrafts(w.deps), { enabled: false, created: 0, returned: 0, failed: 0 });
  assert.equal(w.replies[0].used, false);
  assert.equal(w.proposed.length, 0);
});

test("one waiting draft per group, and a repeated run adds nothing", async () => {
  const w = world(["Do you build mobile apps?", "Can you build a mobile app?", "What is your hourly rate?"]);
  assert.equal((await weeklyDrafts(w.deps)).created, 2);
  assert.deepEqual(w.drafts.map(({ askCount, state }) => [askCount, state]), [[2, "waiting"], [1, "waiting"]]);
  assert.equal((await weeklyDrafts(w.deps)).created, 0);
  assert.equal(w.drafts.length, 2);
  assert.equal(w.proposed.length, 2);
  assert.ok(!JSON.stringify(w.audits).includes("mobile"), "audit rows never hold a question");
});

test("two runs at once make one draft and count each person once", async () => {
  const w = world(["Do you build mobile apps?", "Can you build a mobile app?"]);
  const results = await Promise.all([weeklyDrafts(w.deps), weeklyDrafts(w.deps)]);
  assert.equal(results[0].created + results[1].created, 1);
  assert.deepEqual(w.drafts.map(({ askCount }) => askCount), [2]);
});

test("personal details never reach the AI or the draft, and unusable questions are not read again", async () => {
  const w = world(["Mail me at jo@example.test: do you build mobile apps?", null, "???"]);
  await weeklyDrafts(w.deps);
  assert.ok(!`${w.proposed.join()}${w.drafts[0].question}`.includes("example.test"));
  assert.ok(w.replies.every((row) => row.used));
});

test("the number of groups is limited, and the rest wait for the next run", async () => {
  const w = world(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"].map((word) => `Tell me about ${word}`));
  assert.equal((await weeklyDrafts(w.deps)).created, GROUPS_PER_RUN);
  assert.equal((await weeklyDrafts(w.deps)).created, 8 - GROUPS_PER_RUN);
});

test("a backlog does not hide newer questions that more people asked", async () => {
  const old = Array.from({ length: 500 }, (_, index) => `Tell me about topic${index}`);
  const w = world([...old, ...Array<string>(12).fill("Do you build mobile apps?")]);
  await weeklyDrafts(w.deps);
  assert.equal(w.proposed[0], "Do you build mobile apps?");
  assert.ok(READ_LIMIT > 500);
});

test("names of people and clients leave a question, and public skills stay", async () => {
  const w = world(["Is Kamal Silva's Acme site delayed?", "Do you know React?", "SEO?"]);
  await weeklyDrafts(w.deps);
  assert.doesNotMatch(w.proposed.join(), /kamal|silva|acme/i);
  assert.ok(w.proposed.includes("Do you know React?") && w.proposed.includes("SEO?"));
});

test("a group the AI failed on is kept for the next run", async () => {
  let up = false;
  const w = world(["Do you build mobile apps?"], { propose: async (question) => (up ? { ok: true, question, answer: "" } : { ok: false, errorClass: "timeout" }) });
  assert.deepEqual(await weeklyDrafts(w.deps), { enabled: true, created: 0, returned: 0, failed: 1 });
  assert.equal(w.replies[0].used, false);
  up = true;
  assert.equal((await weeklyDrafts(w.deps)).created, 1);
  assert.equal(w.drafts[0].answer, "");
});

test("a dismissed group stays away until many more people ask", async () => {
  const question = "Do you build mobile apps?";
  const w = world([question]);
  await weeklyDrafts(w.deps);
  Object.assign(w.drafts[0], { state: "dismissed", dismissedCount: 1 });
  w.more(...Array<string>(9).fill(question));
  assert.equal((await weeklyDrafts(w.deps)).returned, 0);
  assert.deepEqual([w.drafts[0].state, w.drafts[0].askCount], ["dismissed", 10]);
  w.more(question);
  assert.equal((await weeklyDrafts(w.deps)).returned, 1);
  assert.deepEqual([w.drafts[0].state, w.drafts[0].askCount], ["waiting", 11]);
  assert.equal(w.proposed.length, 2);
});

test("it stops starting AI calls when the time is nearly used up", async () => {
  let clock = 0;
  const w = world(["Tell me about alpha", "Tell me about bravo", "Tell me about charlie"], {
    now: () => clock,
    propose: async (question) => {
      clock += 20_000;
      return { ok: true, question, answer: "" };
    },
  });
  assert.equal((await weeklyDrafts(w.deps)).created, 2);
});

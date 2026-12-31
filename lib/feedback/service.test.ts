import assert from "node:assert/strict";
import { test } from "node:test";

import { MemoryKv } from "@/lib/cache/memory";
import type { FeedbackRow, NewFeedback } from "@/lib/data/feedback";
import type { Save, Write } from "@/lib/neon/outbox";

import { feedbackFormSchema } from "./schema";
import { submitFeedback, type SubmitFeedbackDeps } from "./service";

/** One argument of a write, counted from the repository name. */
const part = (write: Write | undefined, index: number) => (write as readonly unknown[] | undefined)?.[index];

const NOW = new Date("2026-12-25T10:00:00.000Z");
const DATA = feedbackFormSchema.parse({ name: "Ada", email: "ada@example.com", message: "Shipped on time and the code was a pleasure to read.", consent: "on", token: "t" });
const META = { ipHash: null, userAgent: null, avatar: { accountId: "acc", publicId: "pid", url: "https://img.example/a.webp" } };
const QUOTA = "Your project has exceeded the compute time quota.";

/** `claim`: what the database answers when an invite is claimed. */
function fakes(database: "up" | "resting" | "down", queue = true, claim = true) {
  const stored: Write[] = [];
  const queued: Write[] = [];
  const emails: string[] = [];
  const pending: Promise<unknown>[] = [];
  let asked = 0;
  // As lib/neon/outbox: the queue while resting or down, the database otherwise; a throw when neither takes it.
  const saver = (check?: (results: unknown[]) => void): Save => async (...writes) => {
    if (database === "up") {
      const results = writes.map((write) => (write[1] === "claim" ? claim : { ...(part(write, 2) as NewFeedback), serviceName: "Web apps" }));
      if (writes.length > 1) check?.(results);
      return stored.push(...writes), results;
    }
    if (!queue) throw new Error(QUOTA);
    return queued.push(...writes), null;
  };
  const deps = {
    hasRecentDuplicate: async () => {
      asked += 1;
      if (database !== "up") throw new Error(QUOTA);
      return false;
    },
    saver: (_area: string, check?: (results: unknown[]) => void) => saver(check),
    databaseResting: async () => database === "resting",
    kv: new MemoryKv(),
    kvBackend: () => "upstash",
    // As the real ones: each email records its outcome with the post's own writer.
    notifyModerators: async (feedback: FeedbackRow, write: Save) => {
      emails.push("moderators");
      await write(["feedback", "setEmailStatus", feedback.id, "notifyStatus", "SENT"]);
    },
    sendThanks: async (feedback: FeedbackRow, write: Save) => {
      emails.push("visitor");
      await write(["feedback", "setEmailStatus", feedback.id, "thanksStatus", "SENT"]);
    },
    after: (task: () => Promise<void>) => void pending.push(task()),
  } as unknown as SubmitFeedbackDeps;
  const names = (writes: Write[]) => writes.map(([repo, method]) => `${repo}.${String(method)}`);
  return { deps, stored, queued, names, emails, databaseAsked: () => asked, settle: () => Promise.all(pending) };
}

test("Feedback is stored as Pending and both emails go out", async () => {
  const f = fakes("up");
  const outcome = await submitFeedback(DATA, META, NOW, f.deps);
  await f.settle();
  assert.equal(outcome.kind, "created");
  assert.deepEqual(f.names(f.stored), ["feedback.create", "feedback.setEmailStatus", "feedback.setEmailStatus"]);
  // The row the database gave back is used when there is one.
  assert.equal(outcome.kind === "created" && outcome.feedback.serviceName, "Web apps");
  assert.deepEqual(f.emails.sort(), ["moderators", "visitor"]);
});

test("while the database rests Feedback is held in the queue, both emails go out, and the database is not asked", async () => {
  const f = fakes("resting");
  const outcome = await submitFeedback(DATA, META, NOW, f.deps);
  await f.settle();
  assert.equal(f.databaseAsked(), 0);
  assert.deepEqual(f.stored, []);
  // In order: the row, then what its emails record about it.
  assert.deepEqual(f.names(f.queued), ["feedback.create", "feedback.setEmailStatus", "feedback.setEmailStatus"]);
  const input = part(f.queued[0], 2) as NewFeedback;
  assert.ok(input.id);
  assert.equal(input.createdAt, NOW);
  assert.deepEqual([input.status, input.avatar?.publicId], ["PENDING", "pid"]);
  // The emails get the row as it will be stored.
  assert.ok(outcome.kind === "created");
  assert.deepEqual(
    [outcome.feedback.id, outcome.feedback.createdAt, outcome.feedback.avatarUrl, outcome.feedback.featured],
    [input.id, NOW, "https://img.example/a.webp", false],
  );
  assert.deepEqual(f.queued.slice(1).map((write) => part(write, 2)), [input.id, input.id]);
  assert.deepEqual(f.emails.sort(), ["moderators", "visitor"]);
});

test("the same Feedback twice while the database rests is held once", async () => {
  const f = fakes("resting");
  assert.equal((await submitFeedback(DATA, META, NOW, f.deps)).kind, "created");
  assert.equal((await submitFeedback(DATA, META, NOW, f.deps)).kind, "duplicate");
  assert.deepEqual(f.names(f.queued).filter((name) => name === "feedback.create"), ["feedback.create"]);
});

test("a database that stops answering during the post sends Feedback to the queue", async () => {
  const f = fakes("down");
  assert.equal((await submitFeedback(DATA, META, NOW, f.deps)).kind, "created");
  assert.equal(f.names(f.queued)[0], "feedback.create");
});

test("Feedback that could not be stored or queued is an error, and the retry is not taken for a duplicate", async () => {
  const f = fakes("down", false);
  await assert.rejects(submitFeedback(DATA, META, NOW, f.deps), /quota/);
  await assert.rejects(submitFeedback(DATA, META, NOW, f.deps), /quota/);
  assert.deepEqual(f.emails, []);
});

test("an avatar on a panel account is saved together with a hold on that account", async () => {
  const f = fakes("up");
  const outcome = await submitFeedback(DATA, { ...META, avatar: { ...META.avatar, panel: true } }, NOW, f.deps);
  await f.settle();
  assert.deepEqual(f.names(f.stored).slice(0, 2), ["mediaAccounts.hold", "feedback.create"]);
  assert.equal(part(f.stored[0], 2), "acc");
  assert.equal(outcome.kind === "created" && outcome.feedback.serviceName, "Web apps", "the outcome is the stored row, not the hold");
});

const INVITE = { tokenHash: "hash", expiresAt: new Date(NOW.getTime() + 86_400_000) };
const INVITED = { ...META, invite: INVITE };

test("invited Feedback and the claim of its invite are one save, and the link then works no more", async () => {
  const f = fakes("up");
  const outcome = await submitFeedback(DATA, INVITED, NOW, f.deps);
  await f.settle();
  assert.ok(outcome.kind === "created");
  assert.deepEqual(f.names(f.stored).slice(0, 2), ["feedback.create", "feedbackInvites.claim"]);
  assert.deepEqual((f.stored[1] as readonly unknown[]).slice(2), ["hash", outcome.feedback.id, NOW]);
  assert.equal(outcome.feedback.serviceName, "Web apps", "the row, not the claim, is returned");
  assert.equal((await submitFeedback({ ...DATA, message: `${DATA.message} Again.` }, INVITED, NOW, f.deps)).kind, "closed");
});

test("an invite the database finds closed stores nothing and sends no email", async () => {
  const f = fakes("up", true, false);
  assert.equal((await submitFeedback(DATA, INVITED, NOW, f.deps)).kind, "closed");
  await f.settle();
  assert.deepEqual([f.stored, f.emails], [[], []]);
});

test("two posts at once with one invite: one is taken", async () => {
  for (const database of ["up", "resting"] as const) {
    const f = fakes(database);
    const kinds = await Promise.all(["One", "Two"].map(async (end) => (await submitFeedback({ ...DATA, message: `${DATA.message} ${end}` }, INVITED, NOW, f.deps)).kind));
    await f.settle();
    assert.equal(kinds.filter((kind) => kind === "created").length, 1, database);
    assert.equal(f.names([...f.stored, ...f.queued]).filter((name) => name === "feedback.create").length, 1, database);
  }
});

test("while the database rests an invite is used up through the queue", async () => {
  const f = fakes("resting");
  assert.equal((await submitFeedback(DATA, INVITED, NOW, f.deps)).kind, "created");
  await f.settle();
  assert.deepEqual(f.names(f.queued).slice(0, 2), ["feedback.create", "feedbackInvites.claim"]);
  assert.equal((await submitFeedback({ ...DATA, message: `${DATA.message} Again.` }, INVITED, NOW, f.deps)).kind, "closed");
});

test("a post that could not be stored leaves the invite open for a retry", async () => {
  const f = fakes("down", false);
  for (const _ of [1, 2]) await assert.rejects(submitFeedback(DATA, INVITED, NOW, f.deps), /compute time quota/);
});

test("invited Feedback that scores as spam still waits as Pending", async () => {
  const spam = { ...DATA, email: "ada@mailinator.com", message: "Buy viagra casino crypto now http://a.example http://b.example http://c.example http://d.example SEO backlinks" };
  const open = fakes("up");
  assert.equal((await submitFeedback(spam, META, NOW, open.deps)).kind, "spam");
  const f = fakes("up");
  assert.equal((await submitFeedback(spam, INVITED, NOW, f.deps)).kind, "created");
  const row = part(f.stored[0], 2) as NewFeedback;
  assert.equal(row.status, "PENDING");
  assert.ok(row.spamScore > 0);
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import type { NewFeedback } from "@/lib/data/feedback";

// Single use rests on a row lock and a rollback, which no fake can show. Run it against the local e2e database:
//   set -a; . .tmp-e2e/serve.env; set +a; INVITES_DB_TEST=1 node --conditions=react-server --import tsx --test lib/feedback/invites.db.test.ts
const skip = !process.env.INVITES_DB_TEST;
const now = new Date();
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);
const email = `invite-${randomUUID()}@e2e.test`;

const feedback = (): NewFeedback & { id: string } => ({
  id: randomUUID(), name: "Ada", email, roleLine: null, message: `Invited ${randomUUID()}`, rating: null, serviceGroupId: null, status: "PENDING", spamScore: 0,
  ipHash: null, userAgent: null, notifyStatus: null, thanksStatus: null, rejectedAt: null, avatar: null,
});

after(async () => {
  if (skip) return;
  const { repos } = await import("@/lib/data");
  const { rows } = await repos.feedback.list({ search: email, sort: "newest", take: 100, skip: 0 });
  await repos.feedback.delete(rows.map((row) => row.id));
  await repos.feedbackInvites.revokeUnusedTo(email, now);
});

async function setup(fields: { expiresAt?: Date } = {}) {
  const { repos } = await import("@/lib/data");
  const { saver, applyItem } = await import("@/lib/neon/outbox");
  const tokenHash = randomUUID();
  const invite = await repos.feedbackInvites.create({ name: "Ada", email, note: null, serviceGroupId: null, tokenHash, expiresAt: inDays(30), createdById: "test", ...fields });
  const submit = (row = feedback()) =>
    saver("forms", (results) => {
      if (results.at(-1) !== true) throw new Error("closed");
    })(["feedback", "create", row], ["feedbackInvites", "claim", tokenHash, row.id, now]);
  return { repos, applyItem, tokenHash, invite, submit };
}

test("ten posts at once with one invite store one Feedback", { skip }, async () => {
  const { repos, invite, submit } = await setup();
  const rows = Array.from({ length: 10 }, feedback);
  const results = await Promise.allSettled(rows.map((row) => submit(row)));
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  for (const result of results) if (result.status === "rejected") assert.match(String(result.reason), /closed/);
  const stored = (await Promise.all(rows.map(({ id }) => repos.feedback.get(id)))).filter((row) => row !== null);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].invited, true);
  assert.equal((await repos.feedbackInvites.get(invite.id))?.feedbackId, stored[0].id);

  // Deleting the Feedback never opens the link again.
  await repos.feedback.delete([stored[0].id]);
  const used = await repos.feedbackInvites.get(invite.id);
  assert.deepEqual([used?.feedbackId, Boolean(used?.usedAt)], [null, true]);
  await assert.rejects(submit(), /closed/);
});

test("expired, revoked and renewed links take nothing", { skip }, async () => {
  await assert.rejects((await setup({ expiresAt: now })).submit(), /closed/);
  const revoked = await setup();
  assert.equal(await revoked.repos.feedbackInvites.revoke(revoked.invite.id, now), true);
  assert.equal(await revoked.repos.feedbackInvites.renew(revoked.invite.id, randomUUID(), inDays(30)), false);
  await assert.rejects(revoked.submit(), /closed/);
  const renewed = await setup();
  assert.equal(await renewed.repos.feedbackInvites.renew(renewed.invite.id, randomUUID(), inDays(30)), true);
  await assert.rejects(renewed.submit(), /closed/);
});

test("a queued post for a link that ended meanwhile stays as ordinary Feedback", { skip }, async () => {
  const { repos, applyItem, tokenHash, invite } = await setup();
  await repos.feedbackInvites.revoke(invite.id, now);
  const row = feedback();
  await applyItem({ id: randomUUID(), at: now, writes: [["feedback", "create", row], ["feedbackInvites", "claim", tokenHash, row.id, now]] });
  const stored = await repos.feedback.get(row.id);
  assert.deepEqual([stored?.status, stored?.invited], ["PENDING", false]);
});

test("a new invite revokes only that person's other unused ones, and prune deletes only ended ones", { skip }, async () => {
  const old = await setup();
  const current = await setup();
  await old.repos.feedbackInvites.revokeUnusedTo(email, now, current.invite.id);
  assert.ok((await old.repos.feedbackInvites.get(old.invite.id))?.revokedAt);
  assert.equal((await old.repos.feedbackInvites.get(current.invite.id))?.revokedAt, null);
  await old.repos.feedbackInvites.prune(new Date(now.getTime() + 1));
  assert.equal(await old.repos.feedbackInvites.get(old.invite.id), null);
  assert.ok(await old.repos.feedbackInvites.get(current.invite.id));
});

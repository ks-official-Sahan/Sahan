import assert from "node:assert/strict";
import { test } from "node:test";

import { createToken } from "@/lib/auth/invite-token";
import { feedbackInvitePruneJob } from "@/lib/cron/jobs";
import type { FeedbackInviteRow } from "@/lib/data/feedback-invites";

import { feedbackInvitePath, feedbackInviteToken, isFeedbackInvitePath } from "./invite-path";
import { inviteUseKey, inviteUseSeconds, SENDING, USED } from "./invite-use";
import { findInvite, type FindInviteDeps } from "./invites";

const SECRET = "s".repeat(48);
const NOW = new Date("2026-12-31T10:00:00.000Z");
const later = new Date(NOW.getTime() + 1000);
const { token, hash } = createToken(SECRET);

const row = (fields: Partial<FeedbackInviteRow> = {}): FeedbackInviteRow => ({
  id: "i", name: "Ada", email: null, note: null, serviceGroupId: null, serviceName: null, createdAt: NOW, expiresAt: later, usedAt: null, revokedAt: null, feedbackId: null, ...fields,
});

function deps(found: FeedbackInviteRow | null, mark: string | null | Error = null) {
  const asked: string[] = [];
  const value: FindInviteDeps = {
    find: async (tokenHash) => (asked.push(tokenHash), found),
    kv: { get: async <T,>(key: string) => { if (mark instanceof Error) throw mark; assert.equal(key, inviteUseKey(hash)); return mark as T | null; } },
    secret: () => SECRET,
  };
  return { value, asked };
}

test("a token this site never signed is refused without a database read", async () => {
  const f = deps(row());
  for (const bad of ["", "x", `${token}x`, createToken("o".repeat(48)).token]) assert.equal(await findInvite(bad, NOW, f.value), null);
  assert.deepEqual(f.asked, []);
});

test("an open invite is found by the hash of its token", async () => {
  const f = deps(row());
  const found = await findInvite(token, NOW, f.value);
  assert.ok(found?.status === "OPEN");
  assert.deepEqual(found.use, { tokenHash: hash, expiresAt: later });
  assert.deepEqual(f.asked, [hash]);
});

test("used, revoked, expired and replaced links are not open", async () => {
  const status = async (...args: Parameters<typeof deps>) => (await findInvite(token, NOW, deps(...args).value))?.status;
  assert.equal(await status(row({ usedAt: NOW })), "USED");
  assert.equal(await status(row({ revokedAt: NOW })), "REVOKED");
  assert.equal(await status(row({ expiresAt: NOW })), "EXPIRED", "the end moment is already too late");
  assert.equal(await status(null), "REVOKED");
  assert.equal(await status(row(), USED), "USED", "a post still in the queue");
  assert.equal(await status(row(), SENDING), "OPEN", "a post that may yet fail");
  assert.equal(await status(row(), new Error("redis down")), "OPEN", "the database still decides on submit");
});

test("the used mark outlives the invite", () => {
  assert.equal(inviteUseSeconds({ tokenHash: hash, expiresAt: later }, NOW), 1 + 2 * 86_400);
});

test("invite paths are recognised, and only those", () => {
  assert.equal(feedbackInviteToken(feedbackInvitePath(token)), token);
  assert.equal(feedbackInviteToken(`/f/${token}/`), token);
  for (const path of ["/feedback", "/f", "/", "/x/f/y"]) assert.equal(isFeedbackInvitePath(path), false, path);
});

test("invites are pruned 30 days after they ended, and a failure is reported", async () => {
  let cutoff = 0;
  const job = (prune: (before: Date) => Promise<number>) => feedbackInvitePruneJob({ feedbackInvites: { prune } } as never, NOW.getTime());
  assert.deepEqual(await job(async (before) => ((cutoff = before.getTime()), 3)), { deleted: 3 });
  assert.equal(NOW.getTime() - cutoff, 30 * 86_400_000);
  assert.ok((await job(async () => { throw new Error("db down"); })).error);
});

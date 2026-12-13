import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import type { UserRepo } from "@/lib/data/users";

import { DORMANT_DAYS, RENEW_BATCH, RENEW_LEAD_DAYS, recordSignInLinkGiven, renewCutoff, signInLinkRenewJob, type SignInLinkRenewDeps } from "./sign-in-links";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 13, 2, 15);

type Row = { id: string; email: string; name: string | null; createdAt: Date; lastLoginAt: Date | null; disabledAt: Date | null; signInLinkSentAt: Date };

function row(id: string, over: Partial<Row> = {}): Row {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    createdAt: new Date(NOW - 200 * DAY),
    lastLoginAt: new Date(NOW - 1 * DAY),
    disabledAt: null,
    signInLinkSentAt: new Date(NOW - 12 * DAY),
    ...over,
  };
}

/** Same rules as the Prisma query in lib/data/prisma/users.ts. */
function fakeDb(rows: Row[]) {
  const users = {
    async listDueForSignInLink({ sentBefore, activeSince, limit }: { sentBefore: Date; activeSince: Date; limit: number }) {
      return rows
        .filter((r) => !r.disabledAt && r.signInLinkSentAt <= sentBefore && (r.lastLoginAt ?? r.createdAt) >= activeSince)
        .sort((a, b) => a.signInLinkSentAt.getTime() - b.signInLinkSentAt.getTime())
        .slice(0, limit)
        .map((r) => ({ id: r.id, email: r.email, name: r.name, role: "EDITOR", disabledAt: r.disabledAt, signInLinkSentAt: r.signInLinkSentAt }));
    },
    async swapSignInLinkSentAt(id: string, from: Date, to: Date) {
      const r = rows.find((x) => x.id === id);
      if (!r || r.signInLinkSentAt.getTime() !== from.getTime()) return false;
      r.signInLinkSentAt = to;
      return true;
    },
    async advanceSignInLinkSentAt(id: string, to: Date) {
      const r = rows.find((x) => x.id === id);
      if (r && r.signInLinkSentAt < to) r.signInLinkSentAt = to;
    },
  } as unknown as UserRepo;
  return { users };
}

function deps(rows: Row[], over: Partial<SignInLinkRenewDeps> = {}) {
  const sent: string[] = [];
  const audited: string[] = [];
  const base: SignInLinkRenewDeps = {
    db: fakeDb(rows),
    now: NOW,
    linkDays: 14,
    link: async (at) => ({ url: "https://example.com/s/x.y", expiresAt: new Date(at + 14 * DAY) }),
    send: async (to) => {
      sent.push(to);
      return { ok: true };
    },
    record: async (event) => {
      audited.push(String(event.entityId));
    },
    ...over,
  };
  return { base, sent, audited };
}

describe("signInLinkRenewJob", () => {
  test("renews once the last link is within the lead window of expiry", async () => {
    const rows = [row("due"), row("fresh", { signInLinkSentAt: new Date(NOW - 5 * DAY) })];
    const { base, sent, audited } = deps(rows);
    const result = await signInLinkRenewJob(base);
    assert.deepEqual(result, { sent: 1, failed: 0, error: undefined });
    assert.deepEqual(sent, ["due@example.com"]);
    assert.deepEqual(audited, ["due"]);
    assert.equal(rows[0].signInLinkSentAt.getTime(), NOW);
  });

  test("cutoff sits RENEW_LEAD_DAYS before expiry, and never at or after now", () => {
    assert.equal(renewCutoff(NOW, 14).getTime(), NOW - (14 - RENEW_LEAD_DAYS) * DAY);
    assert.equal(renewCutoff(NOW, 1).getTime(), NOW - DAY);
  });

  test("skips disabled and dormant accounts; never-signed-in counts from creation", async () => {
    const rows = [
      row("disabled", { disabledAt: new Date(NOW - DAY) }),
      row("dormant", { lastLoginAt: new Date(NOW - (DORMANT_DAYS + 1) * DAY) }),
      row("new-invite", { lastLoginAt: null, createdAt: new Date(NOW - 12 * DAY) }),
      row("old-invite", { lastLoginAt: null, createdAt: new Date(NOW - (DORMANT_DAYS + 1) * DAY) }),
    ];
    const { base, sent } = deps(rows);
    await signInLinkRenewJob(base);
    assert.deepEqual(sent, ["new-invite@example.com"]);
  });

  test("does nothing, and reads nothing, while the hidden-login gate is off", async () => {
    let queried = false;
    const db = { users: { listDueForSignInLink: async () => ((queried = true), []) } } as unknown as SignInLinkRenewDeps["db"];
    const { base, sent } = deps([row("due")], { db, link: async () => ({ url: "https://example.com/admin", expiresAt: null }) });
    assert.deepEqual(await signInLinkRenewJob(base), { sent: 0, failed: 0 });
    assert.equal(queried, false);
    assert.deepEqual(sent, []);
  });

  test("a failed send releases the claim so the next run retries", async () => {
    const rows = [row("due")];
    const before = rows[0].signInLinkSentAt.getTime();
    const { base, audited } = deps(rows, { send: async () => ({ ok: false }) });
    const result = await signInLinkRenewJob(base);
    assert.equal(result.failed, 1);
    assert.ok(result.error);
    assert.equal(rows[0].signInLinkSentAt.getTime(), before);
    assert.deepEqual(audited, []);
  });

  test("an overlapping second run sends nothing twice", async () => {
    const rows = [row("a"), row("b")];
    const first = deps(rows);
    const second = deps(rows);
    await Promise.all([signInLinkRenewJob(first.base), signInLinkRenewJob(second.base)]);
    assert.deepEqual([...first.sent, ...second.sent].sort(), ["a@example.com", "b@example.com"]);
  });

  test("sends at most RENEW_BATCH per run, oldest link first", async () => {
    const rows = Array.from({ length: RENEW_BATCH + 5 }, (_, i) => row(`u${i}`, { signInLinkSentAt: new Date(NOW - (13 * DAY - i * 1000)) }));
    const { base, sent } = deps(rows);
    const result = await signInLinkRenewJob(base);
    assert.equal(result.sent, RENEW_BATCH);
    assert.equal(sent[0], "u0@example.com");
  });

  test("a hanging send times out and releases the claim", async () => {
    const rows = [row("due")];
    const before = rows[0].signInLinkSentAt.getTime();
    const { base } = deps(rows, { send: () => new Promise(() => {}), sendTimeoutMs: 10 });
    const result = await signInLinkRenewJob(base);
    assert.equal(result.failed, 1);
    assert.equal(rows[0].signInLinkSentAt.getTime(), before);
  });
});

describe("recordSignInLinkGiven", () => {
  test("stamps the link's issue time, and only moves the clock forward", async () => {
    const rows = [row("u", { signInLinkSentAt: new Date(NOW - 10 * DAY) })];
    const db = fakeDb(rows);
    await recordSignInLinkGiven("u", { url: "x", expiresAt: new Date(NOW + 12 * DAY) }, db, 14);
    assert.equal(rows[0].signInLinkSentAt.getTime(), NOW - 2 * DAY);
    await recordSignInLinkGiven("u", { url: "x", expiresAt: new Date(NOW) }, db, 14);
    assert.equal(rows[0].signInLinkSentAt.getTime(), NOW - 2 * DAY);
  });
});

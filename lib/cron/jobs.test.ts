import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import type { AuditRow } from "@/lib/data/audit";
import type { MaintenanceRepo } from "@/lib/data/maintenance";

import { AI_REQUEST_KEEP_DAYS, AI_USAGE_KEEP_DAYS, AUDIT_PRUNE_BATCH, aiActivityPruneJob, API_USAGE_KEEP_DAYS, apiUsagePruneJob, auditPruneJob, blogPublishJob, revisionPruneJob, sectionPruneJob, sessionCleanupJob, trashPurgeJob, webhookRetryJob, CLEANUP_GRACE_MS } from "./jobs";
import type { ApiClientRepo } from "@/lib/data/api-clients";
import type { WebhookRepo } from "@/lib/data/webhooks";
import type { TrashItem, TrashRepo } from "@/lib/data/trash";

// In-memory maintenance repositories. Each keeps the repository contract
// (lib/data/maintenance.ts) over plain arrays, which is enough to prove the
// job logic (cutoffs, batching, idempotency, counts) without a database. The
// Prisma queries behind the contract are tested in lib/data/prisma/maintenance.test.ts.

type Post = { id: string; status: string; publishAt: Date | null; publishedAt: Date | null };
type Session = { expiresAt: Date; revokedAt: Date | null };
type Expiring = { expiresAt: Date };
type AuditLogRow = { id?: string; createdAt: Date };

function unused(): never {
  throw new Error("not used by this job");
}

function removeWhere<T>(rows: T[], drop: (row: T) => boolean): number {
  const kept = rows.filter((row) => !drop(row));
  const count = rows.length - kept.length;
  rows.splice(0, rows.length, ...kept);
  return count;
}

function fakeMaintenance(data: {
  posts?: Post[];
  sessions?: Session[];
  tokens?: Expiring[];
  mfa?: Expiring[];
  audit?: AuditLogRow[];
}): MaintenanceRepo {
  const { posts = [], sessions = [], tokens = [], mfa = [], audit = [] } = data;
  audit.forEach((row, index) => (row.id ??= `row-${index}`));
  return {
    async publishDuePosts(now) {
      let count = 0;
      for (const post of posts) {
        if (post.status === "SCHEDULED" && post.publishAt && post.publishAt <= now) {
          post.status = "PUBLISHED";
          post.publishedAt = now;
          count++;
        }
      }
      return count;
    },
    async deleteEndedSessions(cutoff) {
      return removeWhere(sessions, (s) => s.expiresAt <= cutoff || (s.revokedAt !== null && s.revokedAt <= cutoff));
    },
    async deleteExpiredAuthTokens(cutoff) {
      return removeWhere(tokens, (t) => t.expiresAt <= cutoff);
    },
    async deleteExpiredMfaChallenges(cutoff) {
      return removeWhere(mfa, (m) => m.expiresAt <= cutoff);
    },
    async oldestAuditIdsBefore(cutoff, take) {
      return audit
        .filter((row) => row.createdAt < cutoff)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .slice(0, take)
        .map((row) => row.id!);
    },
    async deleteAuditRows(ids) {
      const drop = new Set(ids);
      return removeWhere(audit, (row) => drop.has(row.id!));
    },
    pruneRevisions: unused,
    pruneSupersededBlocks: unused,
    ping: unused,
  };
}

const noSync = async () => {};

describe("blogPublishJob", () => {
  test("publishes scheduled posts whose time has come", async () => {
    const past = new Date(Date.now() - 60_000);
    const posts = [
      { id: "1", status: "SCHEDULED", publishAt: past, publishedAt: null },
      { id: "2", status: "DRAFT", publishAt: past, publishedAt: null },
    ];
    const result = await blogPublishJob({ maintenance: fakeMaintenance({ posts }) }, noSync);
    assert.equal(result.published, 1);
    assert.equal(posts[0].status, "PUBLISHED");
    assert.equal(posts[1].status, "DRAFT"); // untouched
  });

  test("leaves posts scheduled for the future alone", async () => {
    const future = new Date(Date.now() + 60_000);
    const posts = [{ id: "1", status: "SCHEDULED", publishAt: future, publishedAt: null }];
    const result = await blogPublishJob({ maintenance: fakeMaintenance({ posts }) }, noSync);
    assert.equal(result.published, 0);
    assert.equal(posts[0].status, "SCHEDULED");
  });

  test("updates the Knowledge only when a post was published, and survives its failure", async () => {
    const posts = [{ id: "1", status: "SCHEDULED", publishAt: new Date(Date.now() - 60_000), publishedAt: null }];
    let synced = 0;
    const sync = async () => {
      synced += 1;
      throw new Error("database busy");
    };
    const client = { maintenance: fakeMaintenance({ posts }) };
    assert.deepEqual(await blogPublishJob(client, sync), { published: 1 });
    assert.deepEqual(await blogPublishJob(client, sync), { published: 0 });
    assert.equal(synced, 1);
  });

  test("idempotent: a second run publishes nothing further", async () => {
    const past = new Date(Date.now() - 60_000);
    const client = { maintenance: fakeMaintenance({ posts: [{ id: "1", status: "SCHEDULED", publishAt: past, publishedAt: null }] }) };
    const first = await blogPublishJob(client, noSync);
    const second = await blogPublishJob(client, noSync);
    assert.equal(first.published, 1);
    assert.equal(second.published, 0);
  });

  test("db failure is caught and reported, not thrown", async () => {
    const maintenance = { ...fakeMaintenance({}), publishDuePosts: async () => { throw new Error("db down"); } };
    const result = await blogPublishJob({ maintenance }, noSync);
    assert.equal(result.published, 0);
    assert.ok(result.error);
  });
});

describe("sessionCleanupJob", () => {
  test("deletes sessions expired past the grace period", async () => {
    const longAgo = new Date(Date.now() - CLEANUP_GRACE_MS - 60_000);
    const recent = new Date(Date.now() - 60_000); // expired, but inside the grace window
    const sessions = [
      { expiresAt: longAgo, revokedAt: null },
      { expiresAt: recent, revokedAt: null },
    ];
    const result = await sessionCleanupJob({ maintenance: fakeMaintenance({ sessions }) });
    assert.equal(result.deleted, 1);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].expiresAt.getTime(), recent.getTime());
  });

  test("deletes sessions revoked past the grace period even if not yet expired", async () => {
    const longAgo = new Date(Date.now() - CLEANUP_GRACE_MS - 60_000);
    const future = new Date(Date.now() + 60 * 60 * 1000);
    const sessions = [{ expiresAt: future, revokedAt: longAgo }];
    const result = await sessionCleanupJob({ maintenance: fakeMaintenance({ sessions }) });
    assert.equal(result.deleted, 1);
    assert.equal(sessions.length, 0);
  });

  test("deletes expired tokens and mfa challenges past the grace period, and sums counts", async () => {
    const longAgo = new Date(Date.now() - CLEANUP_GRACE_MS - 60_000);
    const tokens = [{ expiresAt: longAgo }];
    const mfa = [{ expiresAt: longAgo }, { expiresAt: longAgo }];
    const result = await sessionCleanupJob({ maintenance: fakeMaintenance({ tokens, mfa }) });
    assert.equal(result.deleted, 3);
    assert.equal(tokens.length, 0);
    assert.equal(mfa.length, 0);
  });

  test("idempotent: a second run deletes nothing further", async () => {
    const longAgo = new Date(Date.now() - CLEANUP_GRACE_MS - 60_000);
    const client = { maintenance: fakeMaintenance({ sessions: [{ expiresAt: longAgo, revokedAt: null }] }) };
    const first = await sessionCleanupJob(client);
    const second = await sessionCleanupJob(client);
    assert.equal(first.deleted, 1);
    assert.equal(second.deleted, 0);
  });
});

describe("auditPruneJob", () => {
  function fakeClient(rows: AuditLogRow[]) {
    const created: AuditRow[] = [];
    const audit = {
      async create(row: AuditRow) {
        created.push(row);
      },
      createMany: unused,
      page: unused,
      actionNames: unused,
    };
    return { client: { maintenance: fakeMaintenance({ audit: rows }), audit }, created };
  }

  test("deletes rows older than the retention period and audits the prune", async () => {
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
    const recent = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const rows = [{ createdAt: old }, { createdAt: recent }];
    const { client, created } = fakeClient(rows);
    const result = await auditPruneJob({ retentionDays: 365 }, client);
    assert.equal(result.deleted, 1);
    assert.equal(rows.length, 1);
    assert.equal(created.length, 1);
    assert.equal(created[0].action, "audit.pruned");
  });

  test("deletes a backlog larger than one batch", async () => {
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
    const rows = Array.from({ length: AUDIT_PRUNE_BATCH * 2 + 5 }, () => ({ createdAt: old }));
    const { client } = fakeClient(rows);
    const result = await auditPruneJob({ retentionDays: 365 }, client);
    assert.equal(result.deleted, AUDIT_PRUNE_BATCH * 2 + 5);
    assert.equal(rows.length, 0);
  });

  test("nothing to delete: no rows and no audit write", async () => {
    const recent = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const { client, created } = fakeClient([{ createdAt: recent }]);
    const result = await auditPruneJob({ retentionDays: 365 }, client);
    assert.equal(result.deleted, 0);
    assert.equal(created.length, 0);
  });

  test("respects a custom retention period", async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const { client } = fakeClient([{ createdAt: tenDaysAgo }]);
    const result = await auditPruneJob({ retentionDays: 5 }, client);
    assert.equal(result.deleted, 1);
  });
});

describe("revisionPruneJob", () => {
  test("prunes to the kept count and reports the rows deleted", async () => {
    const kept: number[] = [];
    const maintenance = { ...fakeMaintenance({}), pruneRevisions: async (keep: number) => (kept.push(keep), 7) };
    const result = await revisionPruneJob({ maintenance });
    assert.equal(result.deleted, 7);
    assert.equal(kept.length, 1);
    assert.equal(typeof kept[0], "number");
  });

  test("db failure is caught and reported, not thrown", async () => {
    const maintenance = { ...fakeMaintenance({}), pruneRevisions: async () => { throw new Error("db down"); } };
    const result = await revisionPruneJob({ maintenance });
    assert.equal(result.deleted, 0);
    assert.ok(result.error);
  });
});

describe("sectionPruneJob", () => {
  test("prunes superseded section versions to the history cap and reports the rows deleted", async () => {
    const kept: number[] = [];
    const maintenance = { ...fakeMaintenance({}), pruneSupersededBlocks: async (keep: number) => (kept.push(keep), 3) };
    const result = await sectionPruneJob({ maintenance });
    assert.equal(result.deleted, 3);
    assert.deepEqual(kept, [20]);
  });

  test("db failure is caught and reported, not thrown", async () => {
    const maintenance = { ...fakeMaintenance({}), pruneSupersededBlocks: async () => { throw new Error("db down"); } };
    const result = await sectionPruneJob({ maintenance });
    assert.equal(result.deleted, 0);
    assert.ok(result.error);
  });
});

describe("trashPurgeJob", () => {
  const now = Date.parse("2026-11-30T00:00:00.000Z");
  const item = (id: string, entityType: TrashItem["entityType"], data: unknown): TrashItem => ({
    id,
    entityType,
    entityId: `e-${id}`,
    label: id,
    data,
    deletedById: null,
    deletedAt: new Date(now - 40 * 24 * 60 * 60 * 1000),
  });

  function fakeClient(expired: TrashItem[]) {
    const removed: string[][] = [];
    const created: AuditRow[] = [];
    const trash = {
      async expired(cutoff: Date) {
        assert.ok(cutoff.getTime() < now);
        return expired;
      },
      async remove(ids: string[]) {
        removed.push(ids);
        return ids.length;
      },
    } as unknown as TrashRepo;
    const audit = {
      async create(row: AuditRow) {
        created.push(row);
      },
      createMany: unused,
      page: unused,
      actionNames: unused,
    };
    return { client: { trash, audit }, removed, created };
  }

  test("purges expired items, deletes media files, and keeps an item whose file Cloudinary refused", async () => {
    const expired = [
      item("post", "Post", { post: { slug: "a" } }),
      item("img", "MediaAsset", { asset: { provider: "CLOUDINARY", publicId: "ok" } }),
      item("bad", "MediaAsset", { asset: { provider: "CLOUDINARY", publicId: "refused" } }),
    ];
    const { client, removed, created } = fakeClient(expired);
    const deletedFiles: string[] = [];
    const result = await trashPurgeJob(
      client,
      async (file) => {
        if (file.publicId === "refused") throw new Error("nope");
        deletedFiles.push(`${file.accountId}:${file.publicId}`);
      },
      now
    );
    assert.equal(result.deleted, 2);
    assert.deepEqual(deletedFiles, ["cloudinary:ok"]);
    assert.deepEqual(removed, [["post", "img"]]);
    assert.equal(created.length, 1);
  });

  test("does nothing and writes no audit row when nothing has expired", async () => {
    const { client, removed, created } = fakeClient([]);
    const result = await trashPurgeJob(client, async () => {}, now);
    assert.equal(result.deleted, 0);
    assert.equal(removed.length, 0);
    assert.equal(created.length, 0);
  });
});

describe("webhookRetryJob", () => {
  test("delivers due deliveries and prunes old history", async () => {
    const now = Date.parse("2026-11-30T00:00:00.000Z");
    let prunedBefore: Date | null = null;
    const webhooks = {
      async dueIds() {
        return ["a", "b"];
      },
      async pruneDeliveries(before: Date) {
        prunedBefore = before;
        return 3;
      },
    } as unknown as WebhookRepo;
    const sent: string[][] = [];
    const result = await webhookRetryJob({ webhooks }, async (ids) => sent.push(ids), now);
    assert.deepEqual(result, { retried: 2, deleted: 3 });
    assert.deepEqual(sent, [["a", "b"]]);
    assert.ok(prunedBefore && (prunedBefore as Date).getTime() < now);
  });
});

describe("apiUsagePruneJob", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.parse("2026-12-19T10:00:00.000Z");

  test("deletes usage rows before the UTC day 400 days back, and reports the count", async () => {
    const seen: Date[] = [];
    const client = {
      apiClients: {
        async pruneUsageBefore(day: Date) {
          seen.push(day);
          return 7;
        },
      },
    } as unknown as Pick<ApiClientRepo, "pruneUsageBefore"> & { apiClients: Pick<ApiClientRepo, "pruneUsageBefore"> };
    const result = await apiUsagePruneJob(client as never, now);
    assert.equal(API_USAGE_KEEP_DAYS, 400);
    assert.deepEqual(seen, [new Date(Date.UTC(2026, 11, 19) - 400 * DAY)]);
    assert.deepEqual(result, { deleted: 7 });
  });

  test("a failing delete is reported as an error and deletes nothing", async () => {
    const client = {
      apiClients: {
        async pruneUsageBefore() {
          throw new Error("db down");
        },
      },
    };
    const result = await apiUsagePruneJob(client as never, now);
    assert.equal(result.deleted, 0);
    assert.equal(result.error, "db down");
  });
});

describe("aiActivityPruneJob", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.parse("2026-12-22T12:00:00.000Z");

  function fakeAiActivity(requestDates: Date[], usageDays: Date[]) {
    const pruneCalls: number[] = [];
    const client = {
      aiActivity: {
        async pruneRequestsBefore(before: Date, batch: number) {
          const due = requestDates.filter((d) => d < before).sort((a, b) => a.getTime() - b.getTime()).slice(0, batch);
          for (const d of due) requestDates.splice(requestDates.indexOf(d), 1);
          pruneCalls.push(due.length);
          return due.length;
        },
        async pruneUsageBefore(day: Date) {
          const before = usageDays.length;
          for (let i = usageDays.length - 1; i >= 0; i--) if (usageDays[i]! < day) usageDays.splice(i, 1);
          return before - usageDays.length;
        },
        record: unused,
        list: unused,
      },
    };
    return { client: client as unknown as Parameters<typeof aiActivityPruneJob>[0], pruneCalls };
  }

  test("closed provider incidents past 90 days and limit-alert claims past 62 days go; open ones and every clock, purpose and integration row stay", async () => {
    const incidents = [
      { id: "old-closed", endedAt: new Date(now - 91 * DAY) },
      { id: "recent-closed", endedAt: new Date(now - 10 * DAY) },
      { id: "open", endedAt: null as Date | null },
    ];
    const rows = new Map<string, Date>([
      ["limit:groq::daily:requests:2026-01-01", new Date(now - 63 * DAY)],
      ["limit:groq::monthly:tokens:2026-12-01", new Date(now - 2 * DAY)],
      ["scheduled-checks", new Date(now - 400 * DAY)],
      ["purpose:blog", new Date(now - 400 * DAY)],
      ["integration:Redis", new Date(now - 400 * DAY)],
    ]);
    const client = {
      aiActivity: { pruneRequestsBefore: async () => 0, pruneUsageBefore: async () => 0 },
      aiStrict: { pruneFinished: async () => 0 },
      aiIncidents: {
        pruneClosedBefore: async (before: Date) => {
          const due = incidents.filter((i) => i.endedAt !== null && i.endedAt < before);
          for (const i of due) incidents.splice(incidents.indexOf(i), 1);
          return due.length;
        },
      },
      healthState: {
        pruneLimitAlertsBefore: async (before: Date) => {
          let count = 0;
          for (const [key, alertedAt] of [...rows]) {
            if (key.startsWith("limit:") && alertedAt < before) {
              rows.delete(key);
              count++;
            }
          }
          return count;
        },
      },
    } as unknown as Parameters<typeof aiActivityPruneJob>[0];

    const result = await aiActivityPruneJob(client, now);

    assert.equal(result.error, undefined);
    assert.equal(result.deleted, 2);
    assert.deepEqual(incidents.map((i) => i.id), ["recent-closed", "open"]);
    assert.deepEqual([...rows.keys()].sort(), ["limit:groq::monthly:tokens:2026-12-01", "purpose:blog", "integration:Redis", "scheduled-checks"].sort());
  });

  test("drops request rows older than 90 days in batches, and totals older than two years", async () => {
    const old = Array.from({ length: AUDIT_PRUNE_BATCH + 3 }, (_, i) => new Date(now - (AI_REQUEST_KEEP_DAYS + 1 + i) * DAY));
    const fresh = [new Date(now - 10 * DAY)];
    const usage = [new Date(now - (AI_USAGE_KEEP_DAYS + 2) * DAY), new Date(now - 5 * DAY)];
    const { client, pruneCalls } = fakeAiActivity([...old, ...fresh], usage);

    const result = await aiActivityPruneJob(client, now);

    assert.equal(result.deleted, old.length + 1);
    assert.deepEqual(pruneCalls, [AUDIT_PRUNE_BATCH, 3]);
    assert.equal(usage.length, 1);
  });

  test("a failure in a later batch returns the rows already deleted, with the error", async () => {
    const old = Array.from({ length: AUDIT_PRUNE_BATCH + 1 }, (_, i) => new Date(now - (AI_REQUEST_KEEP_DAYS + 1 + i) * DAY));
    let call = 0;
    const client = {
      aiActivity: {
        pruneRequestsBefore: async (_before: Date, batch: number) => {
          call += 1;
          if (call > 1) throw new Error("second batch failed");
          old.splice(0, batch);
          return batch;
        },
        pruneUsageBefore: unused,
        record: unused,
        list: unused,
      },
    } as unknown as Parameters<typeof aiActivityPruneJob>[0];
    const result = await aiActivityPruneJob(client, now);
    assert.equal(result.deleted, AUDIT_PRUNE_BATCH);
    assert.equal(result.error, "Error");
  });

  test("a failed prune reports the error name only", async () => {
    const client = {
      aiActivity: {
        pruneRequestsBefore: async () => {
          throw new Error("connection string with secret");
        },
        pruneUsageBefore: unused,
        record: unused,
        list: unused,
      },
    } as unknown as Parameters<typeof aiActivityPruneJob>[0];
    const result = await aiActivityPruneJob(client, now);
    assert.equal(result.deleted, 0);
    assert.equal(result.error, "Error");
  });
});

import type { Prisma } from "@prisma/client";

import type { FeedbackInviteRepo, FeedbackInviteRow } from "../feedback-invites";
import type { DbClient } from "./client";

const unused = { usedAt: null, revokedAt: null } as const;

// tokenHash is left out: nothing that reads an invite needs it.
const select = {
  id: true,
  name: true,
  email: true,
  note: true,
  serviceGroupId: true,
  serviceGroup: { select: { name: true } },
  createdAt: true,
  expiresAt: true,
  usedAt: true,
  revokedAt: true,
  feedbackId: true,
} satisfies Prisma.FeedbackInviteSelect;

const toRow = ({ serviceGroup, ...row }: Prisma.FeedbackInviteGetPayload<{ select: typeof select }>): FeedbackInviteRow => ({ ...row, serviceName: serviceGroup?.name ?? null });

export function feedbackInviteRepo(client: DbClient): FeedbackInviteRepo {
  return {
    async create(data) {
      return toRow(await client.feedbackInvite.create({ data, select }));
    },
    async get(id) {
      const row = await client.feedbackInvite.findUnique({ where: { id }, select });
      return row && toRow(row);
    },
    async findByHash(tokenHash) {
      const row = await client.feedbackInvite.findUnique({ where: { tokenHash }, select });
      return row && toRow(row);
    },
    async list({ take, skip }) {
      const [rows, total] = await Promise.all([client.feedbackInvite.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip, select }), client.feedbackInvite.count()]);
      return { rows: rows.map(toRow), total };
    },
    async revokeUnusedTo(email, now, exceptId) {
      await client.feedbackInvite.updateMany({ where: { email, ...unused, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { revokedAt: now } });
    },
    async revoke(id, now) {
      const { count } = await client.feedbackInvite.updateMany({ where: { id, ...unused }, data: { revokedAt: now } });
      return count > 0;
    },
    async renew(id, tokenHash, expiresAt) {
      const { count } = await client.feedbackInvite.updateMany({ where: { id, ...unused }, data: { tokenHash, expiresAt } });
      return count > 0;
    },
    async claim(tokenHash, feedbackId, now) {
      const { count } = await client.feedbackInvite.updateMany({ where: { tokenHash, ...unused, expiresAt: { gt: now } }, data: { usedAt: now, feedbackId } });
      if (count === 0) return false;
      await client.feedback.updateMany({ where: { id: feedbackId }, data: { invited: true } });
      return true;
    },
    async prune(cutoff) {
      const { count } = await client.feedbackInvite.deleteMany({ where: { OR: [{ usedAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }, { expiresAt: { lt: cutoff } }] } });
      return count;
    },
  };
}

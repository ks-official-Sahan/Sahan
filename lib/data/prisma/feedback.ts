import { Prisma } from "@prisma/client";

import { reorder, type FeedbackEmailState, type FeedbackListQuery, type FeedbackRepo, type FeedbackRow, type FeedbackStatus } from "../feedback";
import type { DbClient } from "./client";
import { table } from "./raw";

const include = {
  serviceGroup: { select: { name: true } },
  approvedBy: { select: { name: true } },
  rejectedBy: { select: { name: true } },
} satisfies Prisma.FeedbackInclude;

type Loaded = Prisma.FeedbackGetPayload<{ include: typeof include }>;

function toRow({ serviceGroup, approvedBy, rejectedBy, ...row }: Loaded): FeedbackRow {
  return {
    ...row,
    serviceName: serviceGroup?.name ?? null,
    approvedByName: approvedBy?.name ?? null,
    rejectedByName: rejectedBy?.name ?? null,
    notifyStatus: row.notifyStatus as FeedbackEmailState | null,
    thanksStatus: row.thanksStatus as FeedbackEmailState | null,
    approvedEmailStatus: row.approvedEmailStatus as FeedbackEmailState | null,
  };
}

function orderBy(sort: FeedbackListQuery["sort"]): Prisma.FeedbackOrderByWithRelationInput[] {
  switch (sort) {
    case "oldest":
      return [{ createdAt: "asc" }];
    case "rating-desc":
      return [{ rating: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }];
    case "rating-asc":
      return [{ rating: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }];
    default:
      return [{ createdAt: "desc" }];
  }
}

export function feedbackRepo(client: DbClient): FeedbackRepo {
  /** Writes a new order of the Featured rows in one statement. */
  async function writeOrder(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const orders = ids.map((_, index) => index);
    await client.$executeRaw`
      UPDATE ${table("feedback")} AS f SET "sortOrder" = v.ord
      FROM unnest(${ids}::text[], ${orders}::int[]) AS v(id, ord)
      WHERE f.id = v.id`;
  }

  async function featuredIds(): Promise<string[]> {
    const rows = await client.feedback.findMany({ where: { featured: true }, orderBy: [{ sortOrder: "asc" }, { approvedAt: "asc" }], select: { id: true } });
    return rows.map((row) => row.id);
  }

  return {
    async create({ avatar: given, ...input }) {
      const gone = given?.panel && !(await client.mediaAccount.findUnique({ where: { id: given.accountId }, select: { id: true } }));
      const avatar = gone ? null : given;
      const row = await client.feedback.create({
        data: { ...input, avatarAccountId: avatar?.accountId ?? null, avatarPublicId: avatar?.publicId ?? null, avatarUrl: avatar?.url ?? null },
        include,
      });
      return toRow(row);
    },

    async hasRecentDuplicate({ email, message, since }) {
      const found = await client.feedback.findFirst({ where: { email, message, createdAt: { gte: since } }, select: { id: true } });
      return found !== null;
    },

    async get(id) {
      const row = await client.feedback.findUnique({ where: { id }, include });
      return row ? toRow(row) : null;
    },

    async list({ status, search, serviceGroupId, featuredOnly, ids, sort, take, skip }) {
      const term = search?.trim();
      const where: Prisma.FeedbackWhereInput = {
        ...(status ? { status } : {}),
        ...(serviceGroupId ? { serviceGroupId } : {}),
        ...(featuredOnly ? { featured: true } : {}),
        ...(ids ? { id: ids } : {}),
        ...(term
          ? {
              OR: (["name", "email", "roleLine", "message"] as const).map((field) => ({ [field]: { contains: term, mode: "insensitive" } })),
            }
          : {}),
      };
      const [rows, total] = await Promise.all([client.feedback.findMany({ where, orderBy: orderBy(sort), take, skip, include }), client.feedback.count({ where })]);
      return { rows: rows.map(toRow), total };
    },

    async counts() {
      const groups = await client.feedback.groupBy({ by: ["status"], _count: { _all: true } });
      const counts: Record<FeedbackStatus, number> = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
      for (const group of groups) counts[group.status] = group._count._all;
      return counts;
    },

    async listPublic(take) {
      const rows = await client.feedback.findMany({
        where: { status: "APPROVED" },
        orderBy: [{ featured: "desc" }, { sortOrder: "asc" }, { approvedAt: "desc" }],
        take,
        select: { id: true, name: true, roleLine: true, message: true, rating: true, avatarUrl: true, featured: true, createdAt: true, serviceGroup: { select: { name: true } } },
      });
      return rows.map(({ serviceGroup, createdAt, ...row }) => ({ ...row, serviceName: serviceGroup?.name ?? null, createdAt: createdAt.toISOString() }));
    },

    async listFeatured() {
      const rows = await client.feedback.findMany({ where: { featured: true }, orderBy: [{ sortOrder: "asc" }, { approvedAt: "asc" }], include });
      return rows.map(toRow);
    },

    async setStatus(ids, to, actorId, now) {
      if (ids.length === 0) return [];
      const data: Prisma.FeedbackUncheckedUpdateManyInput =
        to === "APPROVED"
          ? { status: "APPROVED", approvedById: actorId, approvedAt: now, rejectedById: null, rejectedAt: null }
          : { status: "REJECTED", rejectedById: actorId, rejectedAt: now, featured: false };
      const changed = await client.feedback.updateManyAndReturn({ where: { id: { in: ids }, status: { not: to } }, data, select: { id: true } });
      if (changed.length === 0) return [];
      const rows = await client.feedback.findMany({ where: { id: { in: changed.map((row) => row.id) } }, include });
      return rows.map(toRow);
    },

    async setFeatured(id, featured) {
      if (!featured) {
        const result = await client.feedback.updateMany({ where: { id, featured: true }, data: { featured: false } });
        return result.count > 0;
      }
      const last = await client.feedback.aggregate({ where: { featured: true }, _max: { sortOrder: true } });
      const result = await client.feedback.updateMany({
        where: { id, status: "APPROVED", featured: false },
        data: { featured: true, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      });
      return result.count > 0;
    },

    async move(id, direction) {
      const next = reorder(await featuredIds(), id, direction);
      if (!next) return false;
      await writeOrder(next);
      return true;
    },

    async setRoleLine(id, roleLine) {
      const result = await client.feedback.updateMany({ where: { id }, data: { roleLine } });
      return result.count > 0;
    },

    async setAvatar(id, avatar) {
      const before = await client.feedback.findUnique({ where: { id }, select: { avatarAccountId: true, avatarPublicId: true, avatarUrl: true } });
      if (!before) return null;
      await client.feedback.update({
        where: { id },
        data: { avatarAccountId: avatar?.accountId ?? null, avatarPublicId: avatar?.publicId ?? null, avatarUrl: avatar?.url ?? null },
      });
      const previous =
        before.avatarAccountId && before.avatarPublicId && before.avatarUrl ? { accountId: before.avatarAccountId, publicId: before.avatarPublicId, url: before.avatarUrl } : null;
      return { previous };
    },

    async setEmailStatus(id, field, status) {
      await client.feedback.updateMany({ where: { id }, data: { [field]: status } });
    },

    async delete(ids) {
      if (ids.length === 0) return [];
      const rows = await client.feedback.findMany({ where: { id: { in: ids } }, include });
      if (rows.length === 0) return [];
      await client.feedback.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
      return rows.map(toRow);
    },

    async expiredRejected(cutoff, take) {
      const rows = await client.feedback.findMany({ where: { status: "REJECTED", rejectedAt: { lt: cutoff } }, orderBy: { rejectedAt: "asc" }, take, include });
      return rows.map(toRow);
    },
  };
}

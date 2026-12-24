import { Prisma } from "@prisma/client";

import { reviveDates, type TrashEntity } from "@/lib/trash/policy";

import { TrashRestoreError, type TrashItem, type TrashRepo, type TrashRow } from "../trash";
import type { DbClient } from "./client";
import { translateUnique } from "./errors";

const ROW_SELECT = { id: true, entityType: true, entityId: true, label: true, deletedById: true, deletedAt: true } as const;

type Json = Prisma.InputJsonValue;
type Snapshot = Record<string, unknown>;

/** The ids among `ids` that still exist in `table`. */
async function existing(client: DbClient, table: "user" | "mediaAsset", ids: Array<string | null | undefined>): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Set();
  const rows =
    table === "user"
      ? await client.user.findMany({ where: { id: { in: wanted } }, select: { id: true } })
      : await client.mediaAsset.findMany({ where: { id: { in: wanted } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

async function restorePost(client: DbClient, data: Snapshot): Promise<void> {
  const { revisions = [], slugRedirects = [], ...post } = reviveDates(data.post as Snapshot) as Snapshot & {
    revisions?: Snapshot[];
    slugRedirects?: Snapshot[];
  };
  // A cover, author or revision author deleted since is dropped, not a failure.
  const users = await existing(client, "user", [post.authorId as string, ...revisions.map((revision) => revision.createdById as string)]);
  const media = await existing(client, "mediaAsset", [post.coverMediaId as string]);
  if (post.authorId && !users.has(post.authorId as string)) post.authorId = null;
  if (post.coverMediaId && !media.has(post.coverMediaId as string)) post.coverMediaId = null;
  await client.post.create({ data: post as Prisma.PostUncheckedCreateInput });
  if (revisions.length > 0) {
    await client.postRevision.createMany({
      data: revisions.map((revision) => ({
        ...(revision as Prisma.PostRevisionCreateManyInput),
        createdById: users.has(revision.createdById as string) ? (revision.createdById as string) : null,
      })),
    });
  }
  if (slugRedirects.length > 0) {
    await client.postSlugRedirect.createMany({ data: slugRedirects as Prisma.PostSlugRedirectCreateManyInput[], skipDuplicates: true });
  }
}

/** The Outline and written sections of a restored post. Older snapshots have none. */
async function restoreWriting(client: DbClient, snapshot: Snapshot): Promise<void> {
  const { sections = [], ...session } = reviveDates(snapshot) as Snapshot & { sections?: Snapshot[] };
  // Its topic may be gone, or written again since.
  const topic = session.topicId
    ? await client.blogTopic.findFirst({ where: { id: session.topicId as string, writingSession: null }, select: { id: true } })
    : null;
  await client.blogWritingSession.create({
    data: {
      ...(session as Prisma.BlogWritingSessionUncheckedCreateInput),
      topicId: topic?.id ?? null,
      model: (session.model as Json | null) ?? Prisma.DbNull,
      claimToken: null,
      claimedSectionId: null,
      claimUntil: null,
    },
  });
  if (sections.length > 0) await client.blogWritingSection.createMany({ data: sections as unknown as Prisma.BlogWritingSectionCreateManyInput[] });
}

async function requireGroup(found: unknown): Promise<void> {
  if (!found) throw new TrashRestoreError("Its group no longer exists. Recreate the group first.");
}

export function trashRepo(client: DbClient): TrashRepo {
  return {
    async put(items) {
      if (items.length === 0) return;
      await client.trashItem.deleteMany({
        where: { OR: items.map((item) => ({ entityType: item.entityType, entityId: item.entityId })) },
      });
      await client.trashItem.createMany({
        data: items.map((item) => ({ ...item, data: item.data as Json })),
      });
    },
    async snapshotPosts(ids) {
      const posts = await client.post.findMany({ where: { id: { in: ids } }, include: { revisions: true, slugRedirects: true } });
      // No foreign key ties a writing session to its post, so it is a second query.
      const sessions = await client.blogWritingSession.findMany({ where: { postId: { in: ids } }, include: { sections: true } });
      const writing = new Map(sessions.map((session) => [session.postId, session]));
      return posts.map((post) => ({ id: post.id, label: post.title, data: { post, writing: writing.get(post.id) ?? null } }));
    },
    async list(take, entityTypes) {
      // An empty kind list has nothing to show, so no query runs.
      if (entityTypes?.length === 0) return [];
      const where = entityTypes ? { entityType: { in: [...entityTypes] } } : undefined;
      return (await client.trashItem.findMany({ where, orderBy: [{ deletedAt: "desc" }, { id: "desc" }], take, select: ROW_SELECT })) as TrashRow[];
    },
    async find(id) {
      return (await client.trashItem.findUnique({ where: { id } })) as TrashItem | null;
    },
    async remove(ids) {
      if (ids.length === 0) return 0;
      const { count } = await client.trashItem.deleteMany({ where: { id: { in: ids } } });
      return count;
    },
    async expired(cutoff, take) {
      return (await client.trashItem.findMany({ where: { deletedAt: { lt: cutoff } }, orderBy: { deletedAt: "asc" }, take })) as TrashItem[];
    },
    async restore(entityType: TrashEntity, data) {
      const snapshot = data as Snapshot;
      await translateUnique(async () => {
        switch (entityType) {
          case "Post":
            await restorePost(client, snapshot);
            if (snapshot.writing) await restoreWriting(client, snapshot.writing as Snapshot);
            return;
          case "MediaAsset":
            await client.mediaAsset.create({ data: reviveDates(snapshot.asset) as Prisma.MediaAssetUncheckedCreateInput });
            return;
          case "Project":
            await client.project.create({ data: reviveDates(snapshot.row) as Prisma.ProjectUncheckedCreateInput });
            return;
          case "Experience":
            await client.experience.create({ data: reviveDates(snapshot.row) as Prisma.ExperienceUncheckedCreateInput });
            return;
          case "Service": {
            const row = reviveDates(snapshot.row) as Prisma.ServiceUncheckedCreateInput;
            await requireGroup(await client.serviceGroup.findUnique({ where: { id: row.groupId }, select: { id: true } }));
            await client.service.create({ data: row });
            return;
          }
          case "Feedback": {
            // The snapshot is a FeedbackRow: drop its joined names, and any reference that no longer exists.
            const { serviceName: _s, approvedByName: _a, rejectedByName: _r, ...row } = reviveDates(snapshot.row) as Prisma.FeedbackUncheckedCreateInput &
              Record<"serviceName" | "approvedByName" | "rejectedByName", unknown>;
            const [group, users] = await Promise.all([
              row.serviceGroupId ? client.serviceGroup.findUnique({ where: { id: row.serviceGroupId }, select: { id: true } }) : null,
              client.user.findMany({ where: { id: { in: [row.approvedById, row.rejectedById].filter((id): id is string => !!id) } }, select: { id: true } }),
            ]);
            const alive = new Set(users.map((user) => user.id));
            await client.feedback.create({
              data: {
                ...row,
                serviceGroupId: group ? row.serviceGroupId : null,
                approvedById: row.approvedById && alive.has(row.approvedById) ? row.approvedById : null,
                rejectedById: row.rejectedById && alive.has(row.rejectedById) ? row.rejectedById : null,
              },
            });
            return;
          }
          case "Skill": {
            const row = reviveDates(snapshot.row) as Prisma.SkillUncheckedCreateInput;
            await requireGroup(await client.skillGroup.findUnique({ where: { id: row.groupId }, select: { id: true } }));
            await client.skill.create({ data: row });
            return;
          }
        }
      });
    },
  };
}

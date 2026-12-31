import { Prisma, type BlogWritingSection, type BlogWritingSession } from "@prisma/client";
import { z } from "zod";

import { chainItemSchema } from "@sahan-sac/ai-core/chain";
import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { POST_SOURCE_KINDS } from "@sahan-sac/blog-kit/sources";

import type { SectionClaim, WritingRepo, WritingSectionRow, WritingSessionRow, WritingSettings } from "../writing";
import type { DbClient } from "./client";
import { translateUnique } from "./errors";
import { table } from "./raw";

const WITH_SECTIONS = { sections: { orderBy: [{ position: "asc" }, { id: "asc" }] } } satisfies Prisma.BlogWritingSessionInclude;
const NO_CLAIM = { claimToken: null, claimedSectionId: null, claimUntil: null };

/** Stands for a stored source that cannot be read. Private, so the post keeps the rules of a private source instead of losing them. */
const UNREADABLE = { kind: "unpublishedPost" as const, id: "unreadable" };
const sourcesSchema = z.array(z.object({ kind: z.enum(POST_SOURCE_KINDS), id: z.string() }).catch(UNREADABLE)).catch([UNREADABLE]);
const toneSchema = z.enum(WRITING_TONES).catch("Professional");
const lengthSchema = z.enum(WRITING_LENGTHS).catch("Medium");
const stateSchema = z.enum(["waiting", "done", "failed"]).catch("waiting");

function toRow(row: BlogWritingSession & { sections: BlogWritingSection[] }): WritingSessionRow {
  return {
    ...row,
    tone: toneSchema.parse(row.tone),
    length: lengthSchema.parse(row.length),
    // Unreadable JSON means "no choice": the blog's Chain.
    model: chainItemSchema.nullable().catch(null).parse(row.model),
    sources: sourcesSchema.parse(row.sources),
    sections: row.sections.map((section): WritingSectionRow => ({ ...section, state: stateSchema.parse(section.state) })),
  };
}

function settingsData({ model, sources, ...rest }: Partial<WritingSettings>) {
  return {
    ...rest,
    ...(model === undefined ? {} : { model: model ?? Prisma.DbNull }),
    ...(sources === undefined ? {} : { sources: sources.map(({ kind, id }) => ({ kind, id })) }),
  };
}

export function writingRepo(client: DbClient): WritingRepo {
  async function find(where: Prisma.BlogWritingSessionWhereUniqueInput) {
    const row = await client.blogWritingSession.findUnique({ where, include: WITH_SECTIONS });
    return row && toRow(row);
  }

  /** Ends a claim if the token still holds it. The UPDATE also locks the session row until the transaction ends. */
  async function endClaim({ sessionId, sectionId, token }: SectionClaim): Promise<boolean> {
    const { count } = await client.blogWritingSession.updateMany({
      where: { id: sessionId, claimToken: token, claimedSectionId: sectionId },
      data: NO_CLAIM,
    });
    return count === 1;
  }

  async function writeText(text: { sessionId: string; sectionId: string; sectionVersion: number; html: string; summary: string; writtenBy: string }) {
    const { count } = await client.blogWritingSection.updateMany({
      where: { id: text.sectionId, sessionId: text.sessionId, version: text.sectionVersion },
      data: { html: text.html, summary: text.summary, writtenBy: text.writtenBy, state: "done", error: null, version: { increment: 1 } },
    });
    return count === 1;
  }

  return {
    find: (id) => find({ id }),
    findByPost: (postId) => find({ postId }),
    async create({ postId, topicId, createdById, model, sources, ...text }) {
      const row = await translateUnique(() =>
        client.blogWritingSession.create({
          data: {
            ...text,
            model: model ?? Prisma.DbNull,
            sources: sources.map(({ kind, id }) => ({ kind, id })),
            postId,
            topicId,
            createdById,
          },
          include: WITH_SECTIONS,
        })
      );
      return toRow(row);
    },
    async setPost(id, postId) {
      await translateUnique(() => client.blogWritingSession.update({ where: { id }, data: { postId } }));
    },
    async saveSettings(id, expectedVersion, settings) {
      const { count } = await client.blogWritingSession.updateMany({
        where: { id, version: expectedVersion },
        data: { ...settingsData(settings), version: { increment: 1 } },
      });
      return count === 1;
    },
    async saveOutline(id, expectedVersion, entries) {
      const { count } = await client.blogWritingSession.updateMany({
        where: { id, version: expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (count === 0) return null;

      // Read after the UPDATE above took the row lock, so no section save can slip in between.
      const present = new Map(
        (
          await client.blogWritingSection.findMany({
            where: { sessionId: id },
            select: { id: true, position: true, heading: true, notes: true },
          })
        ).map((section) => [section.id, section])
      );
      const placed = entries.map((entry, position) => ({ ...entry, position, before: entry.id ? present.get(entry.id) : undefined }));
      const kept = placed.flatMap(({ before }) => (before ? [before.id] : []));

      await client.blogWritingSection.deleteMany({ where: { sessionId: id, id: { notIn: kept } } });
      const added = placed.filter(({ before }) => !before);
      if (added.length > 0) {
        await client.blogWritingSection.createMany({
          data: added.map(({ heading, notes, position }) => ({ sessionId: id, heading, notes, position })),
        });
      }
      const changed = placed.flatMap(({ before, heading, notes, position }) => {
        if (!before) return [];
        const reworded = before.heading !== heading || before.notes !== notes;
        return reworded || before.position !== position ? [Prisma.sql`(${before.id}::text, ${heading}::text, ${notes}::text, ${position}::integer, ${reworded ? 1 : 0}::integer)`] : [];
      });
      if (changed.length > 0) {
        await client.$executeRaw`
          UPDATE ${table("blog_writing_sections")} AS s
          SET "heading" = v.heading, "notes" = v.notes, "position" = v.position, "version" = s."version" + v.reworded, "updatedAt" = ${new Date()}::timestamp(3)
          FROM (VALUES ${Prisma.join(changed)}) AS v(id, heading, notes, position, reworded)
          WHERE s."id" = v.id`;
      }
      return find({ id });
    },
    async claim({ sessionId, sectionId, token }, now, until) {
      const { count } = await client.blogWritingSession.updateMany({
        where: {
          id: sessionId,
          sections: { some: { id: sectionId } },
          OR: [{ claimUntil: null }, { claimUntil: { lt: now } }],
        },
        data: { claimToken: token, claimedSectionId: sectionId, claimUntil: until },
      });
      return count === 1 ? find({ id: sessionId }) : null;
    },
    release: endClaim,
    async saveSection(text) {
      if (!(await endClaim(text))) return "lost";
      const session = await client.blogWritingSession.findUnique({ where: { id: text.sessionId }, select: { version: true } });
      if (session?.version !== text.sessionVersion) return "changed";
      return (await writeText(text)) ? "saved" : "changed";
    },
    async failSection(claim, error) {
      if (!(await endClaim(claim))) return false;
      const where = { id: claim.sectionId, sessionId: claim.sessionId };
      await client.blogWritingSection.updateMany({ where, data: { error } });
      await client.blogWritingSection.updateMany({ where: { ...where, state: { not: "done" } }, data: { state: "failed" } });
      return true;
    },
    applySection: writeText,
    async deleteForPosts(postIds) {
      await client.blogWritingSession.deleteMany({ where: { postId: { in: postIds } } });
    },
  };
}

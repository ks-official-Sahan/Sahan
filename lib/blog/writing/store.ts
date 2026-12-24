import "server-only";

import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import { isPrivateSourceKind } from "@sahan-sac/blog-kit/sources";

import { audit } from "@/lib/admin/audit";
import { withTx } from "@/lib/data";
import type { WritingSessionRow, WritingSettings } from "@/lib/data/writing";

/** Null is the system itself (the Topic queue). */
export type WritingActor = { id: string; email: string; role: string } | null;

/** Audit rows stay for good, so a heading written from a private source is left out of them. */
export const headingsPrivate = (session: Pick<WritingSessionRow, "sources">) => session.sources.some(({ kind }) => isPrivateSourceKind(kind));

/** The Outline for the audit log: headings (only their number with a private source), never notes or text. */
export const outlineAudit = (session: Pick<WritingSessionRow, "version" | "sections" | "sources">) => ({
  version: session.version,
  ...(headingsPrivate(session) ? { sectionCount: session.sections.length } : { headings: session.sections.map((section) => section.heading) }),
});

class Changed extends Error {}

/** Saves the Outline (and settings) with its audit row; null when the session changed or is gone. */
export async function saveOutlineAs(
  actor: WritingActor,
  before: WritingSessionRow,
  change: { sections: readonly OutlineEntry[]; settings?: Partial<WritingSettings> },
  action: "post.outline.planned" | "post.outline.saved"
): Promise<WritingSessionRow | null> {
  try {
    return await withTx(async (tx) => {
      let version = before.version;
      if (change.settings) {
        if (!(await tx.writing.saveSettings(before.id, version, change.settings))) throw new Changed();
        version += 1;
      }
      const saved = await tx.writing.saveOutline(before.id, version, change.sections);
      if (!saved) throw new Changed();
      await audit(
        {
          action,
          actor,
          entityType: before.postId ? "Post" : "BlogTopic",
          entityId: before.postId ?? before.topicId,
          before: outlineAudit(before),
          after: outlineAudit(saved),
        },
        tx
      );
      return saved;
    });
  } catch (error) {
    if (error instanceof Changed) return null;
    throw error;
  }
}

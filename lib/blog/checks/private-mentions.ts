import type { CheckField, CheckFinding, CheckMetaField } from "@sahan-sac/blog-kit/checks";
import { isPrivateSourceKind, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import { findSourceMentions } from "@/lib/blog/sources/private-steps";
import type { SourceDeps, SourceItem } from "@/lib/blog/sources/core";
import type { WritingSourceRef } from "@/lib/data/writing";

import type { SavedPostFields } from "./extract";

type Field = CheckField | CheckMetaField;

const FIELD_NAMES: Record<Field, string> = {
  title: "title",
  excerpt: "excerpt",
  content: "body",
  coverAlt: "cover image description",
  seoTitle: "SEO title",
  seoDescription: "SEO description",
  slug: "slug",
  category: "category",
  tags: "tags",
};

const NOT_CHECKED: CheckFinding = {
  kind: "unchecked-source",
  message: "Could not check whether the post repeats a detail from a private source. Read it with that in mind before you publish.",
  place: { field: "content" },
};

/**
 * Warns where a post may name or link to a private source of its writing
 * session. The publisher may not be allowed to know that source, so a finding
 * holds the field only: never the source, its kind or what was found.
 * A failure is itself a finding, so it never hides the other checks.
 */
export async function privateMentionFindings(
  fields: SavedPostFields,
  loadRefs: () => Promise<readonly WritingSourceRef[]>,
  deps: SourceDeps,
  onError?: (error: unknown) => void,
): Promise<CheckFinding[]> {
  try {
    const refs = (await loadRefs()).filter((ref): ref is PostSourceRef => isPrivateSourceKind(ref.kind));
    if (refs.length === 0) return [];

    // Every field asks for the same sources: read, and report a failure, once.
    const reads = new Map<string, Promise<SourceItem[]>>();
    const once: SourceDeps = {
      ...deps,
      read(kind, ids) {
        const read =
          reads.get(kind) ??
          deps.read(kind, ids).catch((error: unknown) => {
            deps.onError?.(kind, error);
            return [];
          });
        reads.set(kind, read);
        return read;
      },
    };

    const texts: Record<Field, string> = { ...fields, coverAlt: fields.coverMediaId ? fields.coverAlt : "", tags: fields.tags.join(", ") };
    const found = await Promise.all(
      (Object.keys(FIELD_NAMES) as Field[]).map(async (field) => ({ field, mentions: await findSourceMentions(texts[field], refs, once) })),
    );
    const findings = found
      .filter(({ mentions }) => mentions.some((mention) => mention.found !== "unknown"))
      .map(({ field }): CheckFinding => ({
        kind: "private-source",
        message: `The ${FIELD_NAMES[field]} may repeat a detail from a private source used to write this post. Read it before you publish.`,
        place: { field },
      }));
    const unknown = found.some(({ mentions }) => mentions.some((mention) => mention.found === "unknown"));
    return unknown ? [...findings, NOT_CHECKED] : findings;
  } catch (error) {
    onError?.(error);
    return [NOT_CHECKED];
  }
}

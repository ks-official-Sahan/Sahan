import type { KnowledgeKind } from "@/lib/data/knowledge";
import { forCollection, forContentPublish, forFeedback, forPost, forSettings, forTraining, mergePlans, type InvalidationPlan } from "@/lib/cache/plan";
import { isPageSlug, TAGS } from "@/lib/cache/tags";
import type { ChangedEntity } from "@/lib/data/media-moves";

// What to refresh after a file's address changed (places.ts names every place). Pure.

const KNOWLEDGE: Partial<Record<string, KnowledgeKind>> = { Post: "post", ContentBlock: "page", Project: "work", Experience: "experience", Service: "service", Feedback: "feedback", ChatTrainingEntry: "training" };

/** The originals whose Knowledge must be made again, by kind. A page's sections share one original. */
export function changedKnowledge(changed: readonly ChangedEntity[]): Map<KnowledgeKind, string[]> {
  const out = new Map<KnowledgeKind, Set<string>>();
  for (const { entity, id, refresh } of changed) {
    const kind = KNOWLEDGE[entity];
    const refId = entity === "ContentBlock" ? refresh.pageSlug : id;
    if (kind && refId) out.set(kind, (out.get(kind) ?? new Set()).add(refId));
  }
  return new Map([...out].map(([kind, ids]) => [kind, [...ids].sort()]));
}

/** The public pages and tags that show what changed. Drafts have none. */
export function planFor(changed: readonly ChangedEntity[], consumersOf: (page: string, section: string) => readonly string[] | undefined): InvalidationPlan {
  return mergePlans(
    changed.flatMap(({ entity, refresh }): InvalidationPlan[] => {
      switch (entity) {
        case "Post":
          return refresh.slug && refresh.status !== "DRAFT" ? [forPost(refresh.slug)] : [];
        case "ContentBlock": {
          const { pageSlug: page, sectionSlug: section, status } = refresh;
          return page && section && status === "PUBLISHED" && isPageSlug(page) ? [forContentPublish(page, { consumers: consumersOf(page, section), section })] : [];
        }
        case "Project":
          return [forCollection("projects")];
        case "Experience":
          return [forCollection("experience")];
        case "Service":
          return [forCollection("services")];
        case "Feedback":
          return [forFeedback()];
        case "ChatTrainingEntry":
          return [forTraining()];
        case "Setting":
          return [forSettings(), { tags: [TAGS.settings], paths: [] }];
        default:
          return [];
      }
    })
  );
}

import "server-only";

import { repos } from "@/lib/data";

import { publicOriginals, type ExternalData } from "./originals";
import { SERVICE_SUMMARY, syncKnowledge, type SyncRepos } from "./sync";
import { trainingStatuses, type ChoosableKind, type TrainingStatuses } from "./tags";

/** Every tag of one kind in one query, for a list page. */
export async function trainingFor(kind: ChoosableKind): Promise<TrainingStatuses> {
  return trainingStatuses(await repos.knowledge.states(kind));
}

export interface TrainingChange {
  /** Ids whose choice changed. */
  changed: string[];
  /** Asked to add, but not public now: unpublished, private, hidden or unknown. */
  refused: string[];
  /** Added, but left out of the answers because the text failed the secret filter. */
  blocked: string[];
}

/**
 * Adds or removes Training sources and applies it to the Knowledge, inside the
 * caller's transaction. An item can be added only while it is one of
 * publicOriginals(), whoever asks; that is what keeps private repositories,
 * unpublished items and unapproved Feedback out. Adding a repository or a
 * Package needs `external`; removing one works while GitHub or npm is down.
 */
export async function setTrainingSources(
  tx: SyncRepos,
  input: { kind: ChoosableKind; refIds: readonly string[]; included: boolean; userId: string },
  external: ExternalData = {}
): Promise<TrainingChange> {
  const { kind, included, userId } = input;
  // The summary part is made from the services; it is no original.
  const refIds = [...new Set(input.refIds)].filter((id) => !(kind === "service" && id === SERVICE_SUMMARY));

  await tx.knowledge.lock(kind);
  const before = trainingStatuses(await tx.knowledge.states(kind, refIds));
  const present = new Set(Object.keys(before));
  const allowed = included ? new Set((await publicOriginals(tx, kind, refIds, external)).map(({ refId }) => refId)) : present;
  const refused = refIds.filter((id) => !allowed.has(id));
  const changed = refIds.filter((id) => allowed.has(id) && present.has(id) !== included);
  if (changed.length === 0) return { changed, refused, blocked: [] };

  await tx.knowledge.setIncluded({ kind, refIds: changed, included, userId });
  if (!included && (kind === "repository" || kind === "package")) await tx.knowledge.remove(kind, changed);
  else await syncKnowledge(tx, kind, changed, external);

  const after = included ? trainingStatuses(await tx.knowledge.states(kind, changed)) : {};
  return { changed, refused, blocked: changed.filter((id) => after[id] === "blocked") };
}

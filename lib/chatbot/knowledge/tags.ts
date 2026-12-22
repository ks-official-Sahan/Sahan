import type { PublicSourceKind } from "@sahan-sac/blog-kit/sources";

import { KNOWLEDGE_KINDS, type KnowledgeKind } from "@/lib/data/knowledge";

// The "Used for training" tag and its filter, for every list of originals. Pure:
// the server pages, the client lists and the Server Action share it.

/** What a person may add or remove. The owner part is the site's own, a Training entry has its own page, and nothing private has a kind at all. */
export type ChoosableKind = "page" | PublicSourceKind;
export const isChoosableKind = (kind: unknown): kind is ChoosableKind =>
  kind !== "owner" && kind !== "training" && (KNOWLEDGE_KINDS as readonly unknown[]).includes(kind);

export const KIND_LABEL: Record<KnowledgeKind, string> = {
  owner: "Site owner",
  training: "Training entry",
  page: "Page text",
  service: "Service",
  work: "Work",
  experience: "Experience",
  package: "Package",
  repository: "Repository",
  post: "Post",
  feedback: "Feedback",
  skill: "Skill",
};

/** `blocked`: chosen, but at least one part failed the secret filter. */
export type TrainingStatus = "used" | "blocked";
/** By id of the original. An id that is missing is not in the Knowledge. */
export type TrainingStatuses = Readonly<Record<string, TrainingStatus>>;

export const TRAINING_FILTERS = ["used", "blocked", "unused"] as const;
export type TrainingFilter = (typeof TRAINING_FILTERS)[number];
export const TRAINING_FILTER_LABEL: Record<TrainingFilter, string> = {
  used: "Used for training",
  blocked: "Blocked from training",
  unused: "Not used for training",
};

export const parseTrainingFilter = (value: unknown): TrainingFilter | undefined => TRAINING_FILTERS.find((filter) => filter === value);

export const matchesTraining = (statuses: TrainingStatuses, id: string, filter: TrainingFilter | undefined): boolean =>
  !filter || (statuses[id] ?? "unused") === filter;

/** The same filter for a list the database pages. */
export type IdFilter = { in: string[] } | { notIn: string[] };
export function trainingIds(statuses: TrainingStatuses, filter: TrainingFilter | undefined): IdFilter | undefined {
  if (!filter) return undefined;
  const ids = Object.keys(statuses);
  return filter === "unused" ? { notIn: ids } : { in: ids.filter((id) => statuses[id] === filter) };
}

export function trainingStatuses(states: readonly { refId: string; blockedReason: string | null }[]): TrainingStatuses {
  const statuses: Record<string, TrainingStatus> = {};
  for (const { refId, blockedReason } of states) {
    if (blockedReason !== null) statuses[refId] = "blocked";
    else statuses[refId] ??= "used";
  }
  return statuses;
}

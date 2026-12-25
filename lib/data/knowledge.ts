import type { BuiltPart } from "@sahan-sac/chat-kit/parts";
import type { PublicSourceKind } from "@sahan-sac/blog-kit/sources";

// The Knowledge: the only content the chatbot may read. `KnowledgeReader` is
// all a chat request gets (lib/data/knowledge-reader.ts); the rest is for the
// admin panel, the sync (lib/chatbot/knowledge/sync.ts) and the jobs.

/** In the order `all` returns them: what must never be cut comes first. `owner` is the site's own configuration, `page` a page's text, `training` a Training entry. */
export const KNOWLEDGE_KINDS = ["owner", "training", "page", "service", "work", "experience", "package", "repository", "post", "feedback", "skill"] as const;
export type KnowledgeKind = "owner" | "page" | "training" | PublicSourceKind;

/** Whether a kind's items are in the Knowledge when nobody decided otherwise. */
export const INCLUDED_BY_DEFAULT: Record<KnowledgeKind, boolean> = {
  owner: true,
  page: true,
  work: true,
  experience: true,
  skill: true,
  service: true,
  package: true,
  post: true,
  training: true,
  repository: false,
  feedback: false,
};

export interface KnowledgePartRow {
  id: string;
  kind: KnowledgeKind;
  /** Id of the original: a row id, a page name, a repository id or a Package name. */
  refId: string;
  part: number;
  title: string;
  /** Empty when blockedReason is set. */
  text: string;
  url: string | null;
  core: boolean;
  blockedReason: string | null;
  updatedAt: Date;
}

export interface KnowledgeMatch extends KnowledgePartRow {
  /** Higher is better. Comparable within one search only. */
  rank: number;
  /** Model of the part's current vector, or null when it has none. Only `search` sets it. */
  vectorModel?: string | null;
}

/** What the chatbot may do. Every method leaves blocked parts out. */
export interface KnowledgeReader {
  /** The parts sent with every question: owner, contact options, services. Has no `owner` part until the first rebuild. */
  core(): Promise<KnowledgePartRow[]>;
  /** The parts that match any word of `text`, best first. Empty when it has no searchable word. */
  search(text: string, limit: number): Promise<KnowledgeMatch[]>;
  /** Parts of every kind, core first, then by KNOWLEDGE_KINDS order. */
  all(limit: number): Promise<KnowledgePartRow[]>;
}

/** Search by meaning, for the chatbot. Blocked parts and vectors of an older text or another model never count. */
export interface KnowledgeVectors {
  /** Usable parts, and how many of them have a current vector of `model`. */
  embeddedCount(model: string): Promise<{ total: number; ready: number }>;
  /** The parts closest to `vector`, closest first. `rank` is the cosine: both vectors must have length 1. */
  nearest(model: string, vector: readonly number[], limit: number): Promise<KnowledgeMatch[]>;
}

export interface KnowledgeFilter {
  kind?: KnowledgeKind;
  /** Part of the title or text, ignoring case. */
  query?: string;
  /** true: only blocked parts. false: only usable ones. */
  blocked?: boolean;
  limit: number;
  offset: number;
}

/** What is stored of a part, enough to see whether it changed. */
export type KnowledgePartState = Pick<KnowledgePartRow, "refId" | "part" | "url" | "core" | "blockedReason"> & { hash: string };

/** One original and its new parts. No parts removes it. */
export interface KnowledgeOriginal {
  refId: string;
  parts: readonly BuiltPart[];
}

export interface TrainingSourceDecision {
  kind: KnowledgeKind;
  refId: string;
  included: boolean;
}

export interface PartToEmbed {
  id: string;
  title: string;
  text: string;
  hash: string;
}

export interface KnowledgeRepo extends KnowledgeReader, KnowledgeVectors {
  /** By kind and title, blocked parts included with their reason. */
  list(filter: KnowledgeFilter): Promise<{ rows: KnowledgePartRow[]; total: number }>;

  /** Holds other syncs of this kind back until the transaction ends. Call it before reading the originals. */
  lock(kind: KnowledgeKind): Promise<void>;
  states(kind: KnowledgeKind, refIds?: readonly string[]): Promise<KnowledgePartState[]>;
  /** Replaces every part of each original. A stored vector stays; it counts only while `embeddedHash` equals `hash`. */
  replace(kind: KnowledgeKind, originals: readonly KnowledgeOriginal[]): Promise<void>;
  remove(kind: KnowledgeKind, refIds: readonly string[]): Promise<void>;

  /** Decisions of people, one kind or all. No row means INCLUDED_BY_DEFAULT. */
  decisions(kind?: KnowledgeKind, refIds?: readonly string[]): Promise<TrainingSourceDecision[]>;
  /** Stores the decision only. Call syncKnowledge() in the same transaction to apply it. */
  setIncluded(input: { kind: KnowledgeKind; refIds: readonly string[]; included: boolean; userId: string }): Promise<void>;
  /** Ids of the leads whose approved Draft answer is in the Knowledge now. Never their text. */
  leadsUsed(): Promise<string[]>;

  /** Usable parts without a current vector of `model`, oldest first. */
  toEmbed(model: string, limit: number): Promise<PartToEmbed[]>;
  /** Saves vectors; a part whose text changed since `hash` is skipped. Returns how many were saved. */
  saveEmbeddings(model: string, rows: readonly { id: string; hash: string; embedding: readonly number[] }[]): Promise<number>;
}

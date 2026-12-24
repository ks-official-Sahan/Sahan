import "server-only";

import { buildParts, type BuiltPart } from "@sahan-sac/chat-kit/parts";

import { withTx } from "@/lib/data";
import { INCLUDED_BY_DEFAULT, KNOWLEDGE_KINDS, type KnowledgeKind, type KnowledgePartState } from "@/lib/data/knowledge";
import type { Repos } from "@/lib/data/repos";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import { log } from "@/lib/log";
import { getNpmSnapshot } from "@/lib/npm/source";
import { getSetting } from "@/lib/settings/service";

import { publicOriginals, type ExternalData, type Original, type OriginalRepos } from "./originals";

export type { ExternalData } from "./originals";

// Keeps the Knowledge equal to what is public. The action that changes an
// original calls syncKnowledge() in its own transaction, so a part never
// outlives its original; rebuildKnowledge() is the daily check and the first fill.

export type SyncRepos = OriginalRepos & Pick<Repos, "knowledge">;

/** The refId of the one part that lists every service, sent with every question. */
export const SERVICE_SUMMARY = "summary";

/** What syncKnowledge needs for `kind`: nothing for kinds this site stores itself. Throws when GitHub or npm cannot be read. */
export async function loadExternal(kind: KnowledgeKind): Promise<ExternalData> {
  if (kind === "repository") {
    const [snapshot, settings] = await Promise.all([getGitHubSnapshot(), getSetting("github.feed")]);
    return { github: { snapshot, settings } };
  }
  if (kind === "package") {
    const [snapshot, choice] = await Promise.all([getNpmSnapshot(), getSetting("npm.packages")]);
    return { npm: { snapshot, choice } };
  }
  return {};
}

/**
 * Makes the parts of these originals (all of the kind without `refIds`) match
 * what is public now and what the team decided. Call it after the change, in the
 * same transaction. Returns how many originals changed.
 */
export async function syncKnowledge(tx: SyncRepos, kind: KnowledgeKind, refIds?: readonly string[], external: ExternalData = {}): Promise<number> {
  // One service changes the summary of all of them.
  const ids = kind === "service" ? undefined : refIds;
  if (ids?.length === 0) return 0;

  await tx.knowledge.lock(kind);
  const originals = await publicOriginals(tx, kind, ids, external);
  const decided = new Map((await tx.knowledge.decisions(kind, ids)).map((row) => [row.refId, row.included]));
  const stored = Map.groupBy(await tx.knowledge.states(kind, ids), (state) => state.refId);

  const wanted = originals
    .filter(({ refId }) => decided.get(refId) ?? INCLUDED_BY_DEFAULT[kind])
    .map((original) => ({ original, refId: original.refId, parts: buildParts(original.sections) }))
    .filter(({ parts }) => parts.length > 0);
  const next: Array<{ refId: string; parts: BuiltPart[] }> = wanted.map(({ refId, parts }) => ({ refId, parts }));
  if (kind === "service") {
    const usable = wanted.filter(({ parts }) => parts.every((part) => part.blockedReason === null)).map(({ original }) => original);
    if (usable.length > 0) next.push({ refId: SERVICE_SUMMARY, parts: serviceSummary(usable) });
  }

  const changed = next.filter(({ refId, parts }) => !same(parts, stored.get(refId) ?? []));
  const kept = new Set(next.map(({ refId }) => refId));
  const gone = [...stored.keys()].filter((refId) => !kept.has(refId));

  await tx.knowledge.remove(kind, gone);
  if (changed.length > 0) await tx.knowledge.replace(kind, changed);
  return changed.length + gone.length;
}

function same(parts: readonly BuiltPart[], stored: readonly KnowledgePartState[]): boolean {
  if (parts.length !== stored.length) return false;
  const byPart = new Map(stored.map((state) => [state.part, state]));
  return parts.every((part) => {
    const state = byPart.get(part.part);
    return state !== undefined && state.hash === part.hash && state.url === part.url && state.core === part.core && state.blockedReason === part.blockedReason;
  });
}

function serviceSummary(services: readonly Original[]): BuiltPart[] {
  const groups = Map.groupBy(services, (service) => service.group ?? "Other");
  const text = [...groups].map(([group, items]) => `${group}: ${items.map((item) => item.name).join(", ")}`).join("\n");
  return buildParts([{ title: "Services offered", text, url: "/about", core: true }]);
}

export interface RebuildDeps {
  external: typeof loadExternal;
  /** Runs one kind's sync in its own transaction and gives back how many originals changed. */
  inTx(fn: (tx: SyncRepos) => Promise<number>, kind: KnowledgeKind): Promise<number>;
}

export const KNOWLEDGE_TX_TIMEOUT_MS = 20_000;

export const realDeps: RebuildDeps = { external: loadExternal, inTx: (fn) => withTx(fn, { timeout: KNOWLEDGE_TX_TIMEOUT_MS }) };

/** Syncs every kind, each in its own transaction. A kind that fails keeps its parts. */
export async function rebuildKnowledge(deps: RebuildDeps = realDeps): Promise<{ changed: number; failed: KnowledgeKind[] }> {
  let changed = 0;
  const failed: KnowledgeKind[] = [];
  const sync = async (kind: KnowledgeKind) => {
    try {
      const external = await deps.external(kind);
      changed += await deps.inTx((tx) => syncKnowledge(tx, kind, undefined, external), kind);
    } catch (error) {
      failed.push(kind);
      // The name only: a database error message can quote the row it failed on.
      log.error("knowledge sync failed", { kind, error: error instanceof Error ? error.name : "unknown" });
    }
  };

  for (const kind of KNOWLEDGE_KINDS) if (kind !== "owner") await sync(kind);
  // Last on purpose: an owner part means the Knowledge was filled once (./job.ts). GitHub or npm being down does not hold it back.
  if (failed.every((kind) => kind === "repository" || kind === "package")) await sync("owner");
  return { changed, failed };
}

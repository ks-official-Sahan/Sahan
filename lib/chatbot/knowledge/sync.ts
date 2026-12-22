import "server-only";

import type { KnowledgeKind } from "@/lib/data/knowledge";
import type { Repos } from "@/lib/data/repos";
import type { GitHubSnapshot } from "@/lib/github-feed/types";
import type { NpmSnapshot } from "@/lib/npm/view";

/** GitHub and npm answers, fetched before the transaction so no request waits inside it. */
export interface ExternalData {
  github?: GitHubSnapshot;
  npm?: NpmSnapshot;
}

/** What syncKnowledge needs for `kind`: nothing for kinds this site stores itself. */
export async function loadExternal(_kind: KnowledgeKind): Promise<ExternalData> {
  throw new Error("not built yet");
}

/** Makes the parts of these originals (all of the kind without `refIds`) match what is public now. Returns how many originals changed. */
export async function syncKnowledge(_tx: Repos, _kind: KnowledgeKind, _refIds?: readonly string[], _external?: ExternalData): Promise<number> {
  throw new Error("not built yet");
}

/** Syncs every kind, each in its own transaction. */
export async function rebuildKnowledge(): Promise<{ changed: number; failed: KnowledgeKind[] }> {
  throw new Error("not built yet");
}

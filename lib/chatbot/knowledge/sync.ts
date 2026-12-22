import "server-only";

import type { KnowledgeKind } from "@/lib/data/knowledge";
import type { Repos } from "@/lib/data/repos";

export async function syncKnowledge(_tx: Repos, _kind: KnowledgeKind, _refIds?: readonly string[]): Promise<void> {
  throw new Error("not built yet");
}

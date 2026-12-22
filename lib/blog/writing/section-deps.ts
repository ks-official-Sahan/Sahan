import "server-only";

import type { PublicSourceKind } from "@sahan-sac/blog-kit/sources";

import type { SourcesConfirmation } from "@/lib/blog/sources/core";

import type { SectionDeps } from "./sections";

/** Sources the queue read itself, with no writer to confirm them. Public kinds only. */
export interface QueueSources {
  refs: ReadonlyArray<{ kind: PublicSourceKind; id: string }>;
  /** previewSources(refs).text, as it is. */
  text: string;
}

/** A writer's request: the session's saved sources, private ones included, against what the writer confirmed. */
export function adminSectionDeps(_confirmation: SourcesConfirmation | null): SectionDeps {
  throw new Error("Not built yet (#155).");
}

/** The Topic queue: only the text given here is sent. A session that holds a private source is refused. */
export function queueSectionDeps(_sources: QueueSources): SectionDeps {
  throw new Error("Not built yet (#155).");
}

import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import type { PostSourceRef, PrivateSourceKind, SourcesPreview } from "@sahan-sac/blog-kit/sources";

import type { SourceActor, SourceDeps, SourcesConfirmation } from "./core";

export interface PrivateSourceDeps extends SourceDeps {
  /** Writes the audit rows. Throws when it cannot, and then nothing is sent. */
  auditUse(uses: ReadonlyArray<{ kind: PrivateSourceKind; id: string }>, actor: SourceActor, sessionId: string | undefined): Promise<void>;
  env: { OPENAI_BASE_URL?: string; ANTHROPIC_BASE_URL?: string };
}

/** Never holds the name or link that was found. */
export interface SourceMention {
  kind: PrivateSourceKind;
  id: string;
  /** "unknown": the source is gone, so its name could not be looked for. */
  found: "name" | "link" | "unknown";
}

export interface SourcesStep<T> {
  /** The sources saved on the writing session, private ones included. */
  refs: readonly PostSourceRef[];
  /** From getOptionalUser() in this request. */
  actor: SourceActor;
  confirmation: SourcesConfirmation | null | undefined;
  sessionId?: string;
  ai: BlogAiDeps;
  /** The step's model call. Use only the `ai` given here: it holds only the Providers these sources may go to. */
  run(step: { sourcesText: string; ai: BlogAiDeps }): Promise<T>;
}

export type SourcesStepResult<T> =
  /** Call `mentions` with the new text (or HTML) before saving it, and show what it returns. */
  | { status: "ok"; value: T; mentions(text: string): SourceMention[] }
  | { status: "changed" | "unconfirmed"; preview: SourcesPreview }
  /** Not a developer, or no Provider that does not train. `error` is a fixed sentence, safe to show and store. */
  | { status: "refused"; error: string };

/** The one way to run a writing step with Post sources, public or private. */
export async function runStepWithSources<T>(_step: SourcesStep<T>, _deps: PrivateSourceDeps): Promise<SourcesStepResult<T>> {
  throw new Error("Not built yet (#157).");
}

/** The output check for a saved post, from its session's sources: for the check before publishing. */
export async function findSourceMentions(_text: string, _refs: readonly PostSourceRef[], _deps: SourceDeps): Promise<SourceMention[]> {
  throw new Error("Not built yet (#157).");
}

/** Saved sources as `actor` may see them: a private one is only "Private source" to anyone but a developer. */
export function visibleSourceRefs(_refs: readonly PostSourceRef[], _actor: Pick<SourceActor, "role">): Array<PostSourceRef | { kind: "private" }> {
  throw new Error("Not built yet (#157).");
}

/** Everything above over this app's own data. */
export function realPrivateSourceDeps(): PrivateSourceDeps {
  throw new Error("Not built yet (#157).");
}

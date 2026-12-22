import "server-only";

import { checkClaims, LINK_MARK } from "@sahan-sac/blog-kit/claims";
import type { CheckResult } from "@sahan-sac/blog-kit/checks";
import type { AiHelperFailure, BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { isPublicSourceKind, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import type { WritingSettings } from "@/lib/data/writing";
import { previewSources, type SourceActor, type SourceDeps } from "@/lib/blog/sources/core";

import { toCheckablePost, type PostFields } from "./extract";

/** The claims check's answer: findings like any other check's, and what the writer must know about its reach. */
export interface ClaimsCheckResult extends CheckResult {
  notes: string[];
}

const NO_SOURCES_NOTE = "No Post source or pasted text is saved with this post, so only its links counted as support.";
const PRIVATE_NOTE = "A private Post source was left out and not sent again, so a statement from it can appear here.";
const UNREADABLE_NOTE = "A Post source is no longer available and was left out.";
const CUT_NOTE = "The post is very long, so its end was not checked.";

export async function runClaimsCheck(
  fields: PostFields,
  saved: Pick<WritingSettings, "sources" | "reference"> | null,
  deps: { actor: SourceActor; sources: SourceDeps; ai: BlogAiDeps; signal?: AbortSignal },
): Promise<({ ok: true } & ClaimsCheckResult) | AiHelperFailure> {
  const refs = saved?.sources ?? [];
  // Filtered here, before any read: what a developer may send once while writing is still never sent again.
  const publicRefs = refs.filter((ref): ref is PostSourceRef => isPublicSourceKind(ref.kind));
  const preview = await previewSources(publicRefs, deps.actor, deps.sources);
  const reference = saved?.reference.trim() ?? "";

  const { texts } = toCheckablePost({ ...fields, content: fields.content.replace(/<\/a>/gi, `${LINK_MARK}</a>`) });
  const result = await checkClaims(
    { texts: { title: texts.title, excerpt: texts.excerpt, content: texts.content }, sourcesText: preview.text, reference },
    deps.ai,
    { signal: deps.signal },
  );
  if (!result.ok) return result;

  const notes = [
    !refs.length && !reference && NO_SOURCES_NOTE,
    publicRefs.length < refs.length && PRIVATE_NOTE,
    preview.dropped.length > 0 && UNREADABLE_NOTE,
    result.cut && CUT_NOTE,
  ].filter((note) => note !== false);
  return { ok: true, findings: result.findings, notes };
}

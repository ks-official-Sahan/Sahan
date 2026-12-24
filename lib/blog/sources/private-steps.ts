import type { AiProvider } from "@sahan-sac/ai-core/providers";
import { trainingTerms } from "@sahan-sac/ai-core/policy";
import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { mentionIn, type SourceMention, type SourceWatch } from "@sahan-sac/blog-kit/redact";
import { isPrivateSourceKind, sourceKey, type PostSourceRef, type PrivateSourceKind, type SourcesPreview } from "@sahan-sac/blog-kit/sources";

import { SUPER_ROLE } from "@/lib/auth/kit-config";

import { allowedKinds, loadSourcesText, type SourceActor, type SourceDeps, type SourcesConfirmation } from "./core";

// Running a writing step with Post sources. Private text reaches a model only
// through here: developer, confirmed text, Providers that do not train, and an
// audit row, in that order. Pure: ./private.ts gives it this app's own data.

export interface PrivateUse {
  kind: PrivateSourceKind;
  id: string;
}

export interface PrivateSourceDeps extends SourceDeps {
  /** Writes the audit rows. Throws when it cannot, and then nothing is sent. */
  auditUse(uses: readonly PrivateUse[], actor: SourceActor, sessionId: string | undefined): Promise<void>;
  /** The AI environment in use, saved credentials included. */
  aiEnv(): Promise<{ OPENAI_BASE_URL?: string; ANTHROPIC_BASE_URL?: string }>;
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

export const PRIVATE_NEEDS_DEVELOPER = "This post uses a private source, so only a developer can continue writing it.";
export const NO_PRIVATE_PROVIDER =
  "Private sources can go only to an AI provider whose terms say it does not train on prompts, and none is available now. Turn one on in AI settings, or remove the private sources.";

/** The vendor's own address. Behind another one, the terms on record are not the terms that apply. */
const VENDOR_HOSTS = { openai: ["OPENAI_BASE_URL", "api.openai.com"], anthropic: ["ANTHROPIC_BASE_URL", "api.anthropic.com"] } as const;

/** The Providers private text may go to: terms on record that say no training. Unknown terms count as training. */
export function privateProviders(providers: readonly AiProvider[], env: { OPENAI_BASE_URL?: string; ANTHROPIC_BASE_URL?: string }): AiProvider[] {
  return providers.filter((provider) => {
    const id = provider.group ?? provider.name;
    if (trainingTerms(id).verdict !== "no") return false;
    if (!Object.hasOwn(VENDOR_HOSTS, id)) return true;
    const [variable, host] = VENDOR_HOSTS[id as keyof typeof VENDOR_HOSTS];
    const address = env[variable];
    return !address || (URL.canParse(address) && new URL(address).protocol === "https:" && new URL(address).hostname === host);
  });
}

/** `ai` with only the Providers that text written from these sources may go to; null when none is left. */
export async function aiForSources(refs: readonly PostSourceRef[], ai: BlogAiDeps, deps: Pick<PrivateSourceDeps, "aiEnv">): Promise<BlogAiDeps | null> {
  if (!refs.some(({ kind }) => isPrivateSourceKind(kind))) return ai;
  const providers = privateProviders(ai.providers, await deps.aiEnv());
  return providers.length > 0 ? { ...ai, providers } : null;
}

const privateRefs = (refs: readonly PostSourceRef[]): PrivateUse[] =>
  [...new Map(refs.map((ref) => [sourceKey(ref), ref])).values()].flatMap(({ kind, id }) => (isPrivateSourceKind(kind) ? [{ kind, id }] : []));

async function outputCheck(uses: readonly PrivateUse[], deps: SourceDeps): Promise<(text: string) => SourceMention[]> {
  const watches = new Map<string, SourceWatch>();
  await Promise.all(
    [...new Set(uses.map((use) => use.kind))].map(async (kind) => {
      try {
        for (const { id, watch } of await deps.read(kind, uses.filter((use) => use.kind === kind).map((use) => use.id))) {
          if (watch) watches.set(sourceKey({ kind, id }), watch);
        }
      } catch (error) {
        deps.onError?.(kind, error);
      }
    }),
  );
  return (text) =>
    uses.flatMap((use) => {
      const watch = watches.get(sourceKey(use));
      const found = watch ? mentionIn(text, watch) : "unknown";
      return found ? [{ ...use, found }] : [];
    });
}

/** The one way to run a writing step with Post sources, public or private. */
export async function runStepWithSources<T>({ refs, actor, confirmation, sessionId, ai, run }: SourcesStep<T>, deps: PrivateSourceDeps): Promise<SourcesStepResult<T>> {
  // Every saved private source counts, one that is gone too: the outline and the
  // summaries of finished sections were written from it.
  const saved = privateRefs(refs);
  let allowed = ai;
  if (saved.length > 0) {
    const kinds = await allowedKinds(saved.map((use) => use.kind), actor, deps);
    if (saved.some((use) => !kinds.has(use.kind))) return { status: "refused", error: PRIVATE_NEEDS_DEVELOPER };
    const kept = await aiForSources(refs, ai, deps);
    if (!kept) return { status: "refused", error: NO_PRIVATE_PROVIDER };
    allowed = kept;
  }

  const sources = await loadSourcesText(refs, actor, confirmation, deps, { includePrivate: true });
  if (sources.status !== "ok") return sources;

  const mentions = await outputCheck(saved, deps);
  const sent = privateRefs(sources.preview.items);
  if (sent.length > 0) await deps.auditUse(sent, actor, sessionId);
  return { status: "ok", value: await run({ sourcesText: sources.preview.text, ai: allowed }), mentions };
}

/**
 * The output check for a saved post, for the check before publishing. `refs`
 * must come from its writing session, never from a request: whoever may publish
 * runs this, and it reads the sources without the developer gate.
 */
export async function findSourceMentions(text: string, refs: readonly PostSourceRef[], deps: SourceDeps): Promise<SourceMention[]> {
  return (await outputCheck(privateRefs(refs), deps))(text);
}

/** Saved sources as `actor` may see them: a private one is only "Private source" to anyone but a developer. */
export function visibleSourceRefs(refs: readonly PostSourceRef[], actor: Pick<SourceActor, "role">): Array<PostSourceRef | { kind: "private" }> {
  return refs.map(({ kind, id }) => (!isPrivateSourceKind(kind) || actor.role === SUPER_ROLE ? { kind, id } : { kind: "private" }));
}

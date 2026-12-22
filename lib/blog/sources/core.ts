import {
  buildSourcesText,
  finalSourceText,
  isPrivateSourceKind,
  isPublicSourceKind,
  MAX_SOURCES,
  POST_SOURCE_KINDS,
  PUBLIC_SOURCE_KINDS,
  sourceKey,
  sourcesDigest,
  type PostSourceKind,
  type PostSourceRef,
  type SourceOption,
  type SourcesPreview,
} from "@sahan-sac/blog-kit/sources";
import type { SourceWatch } from "@sahan-sac/blog-kit/redact";
import type { z } from "zod";

import { SUPER_ROLE } from "@/lib/auth/kit-config";

import type { sourcesConfirmationSchema } from "./schema";

// Listing, previewing and sending Post sources, with the reads injected
// (./kinds.ts), so the rules are tested without a database.

/** The signed-in user. `role` is the real role from the session, never a masked one. */
export interface SourceActor {
  id: string;
  email: string;
  role: string;
}

export type SourcesConfirmation = z.infer<typeof sourcesConfirmationSchema>;

export interface SourceItem {
  id: string;
  label: string;
  text: string;
  /** Every private item has one: applied to its text and to a developer's edit of it. */
  redact?(text: string): string;
  /** Its name and links, for the output check. Never leaves the server. */
  watch?: SourceWatch;
}

export type SourceEdit = NonNullable<SourcesConfirmation["edits"]>[number];

/** Off unless asked for: a caller that sends text itself would skip the Provider rule and the audit row (./private-steps.ts). */
export interface PrivateOptions {
  includePrivate?: boolean;
  edits?: readonly SourceEdit[];
}

export interface SourceDeps {
  /** What the picker may offer of a kind, read from live data. */
  list(kind: PostSourceKind): Promise<SourceOption[]>;
  /** The items among `ids` that qualify for this kind now, with their text. One read however many ids. */
  read(kind: PostSourceKind, ids: readonly string[]): Promise<SourceItem[]>;
  /** Whether this user is a developer in the database now. Left out: nobody is, and no private kind is read. */
  isDeveloper?(userId: string): Promise<boolean>;
  /** A kind that could not be read. Told the kind only: no id, name or content. */
  onError?(kind: PostSourceKind, error: unknown): void;
}

export type SourcesResult =
  /** The digest matches: send `preview.text` as it is, without reading again. */
  | { status: "ok"; preview: SourcesPreview }
  /** The text changed since the preview: refuse, and show this one. */
  | { status: "changed"; preview: SourcesPreview }
  /** Nothing was confirmed: refuse, and show this one. */
  | { status: "unconfirmed"; preview: SourcesPreview };

/**
 * The one gate for list, preview and send. A private kind needs the developer
 * role, read from the database now: the session's copy can be 30 seconds old.
 */
export async function allowedKinds(kinds: readonly PostSourceKind[], actor: SourceActor, deps: Pick<SourceDeps, "isDeveloper">): Promise<Set<PostSourceKind>> {
  const developer = kinds.some(isPrivateSourceKind) && actor.role === SUPER_ROLE && (await deps.isDeveloper?.(actor.id)) === true;
  return new Set(kinds.filter((kind) => isPublicSourceKind(kind) || (developer && isPrivateSourceKind(kind))));
}

/** Private kinds are listed only for a developer who writes in steps, the one place that can use them. */
export async function listSources(
  actor: SourceActor,
  deps: SourceDeps,
  { includePrivate = false }: { includePrivate?: boolean } = {},
): Promise<{ options: SourceOption[]; unavailable: PostSourceKind[] }> {
  const allowed = await allowedKinds(includePrivate ? POST_SOURCE_KINDS : PUBLIC_SOURCE_KINDS, actor, deps);
  const unavailable: PostSourceKind[] = [];
  const lists = await Promise.all(
    [...allowed].map(async (kind) => {
      try {
        return await deps.list(kind);
      } catch (error) {
        deps.onError?.(kind, error);
        unavailable.push(kind);
        return [];
      }
    }),
  );
  return { options: lists.flat(), unavailable };
}

/** Reads every source again and builds the text. Needs no confirmation: the Topic queue, which has no writer to ask, uses this. */
export async function previewSources(refs: readonly PostSourceRef[], actor: SourceActor, deps: SourceDeps, { includePrivate = false, edits = [] }: PrivateOptions = {}): Promise<SourcesPreview> {
  const chosen = [...new Map(refs.map((ref) => [sourceKey(ref), { kind: ref.kind, id: ref.id }])).values()].slice(0, MAX_SOURCES);

  const allowed = await allowedKinds(chosen.map((ref) => ref.kind).filter((kind) => includePrivate || isPublicSourceKind(kind)), actor, deps);
  const editOf = new Map(edits.map((edit) => [sourceKey(edit), edit.text]));

  const idsByKind = new Map<PostSourceKind, string[]>();
  for (const { kind, id } of chosen) {
    if (allowed.has(kind)) idsByKind.set(kind, [...(idsByKind.get(kind) ?? []), id]);
  }
  const found = new Map<string, { label: string; text: string }>();
  await Promise.all(
    [...idsByKind].map(async ([kind, ids]) => {
      try {
        for (const { id, label, text, redact } of await deps.read(kind, ids)) {
          const key = sourceKey({ kind, id });
          if (isPublicSourceKind(kind)) found.set(key, { label, text: finalSourceText(text) });
          // Redacted before it is shortened: a cut could hide half an address from the patterns.
          else if (redact) found.set(key, { label, text: finalSourceText(redact(editOf.get(key) ?? text)) });
        }
      } catch (error) {
        deps.onError?.(kind, error);
      }
    }),
  );

  const items = chosen.flatMap((ref) => {
    const item = found.get(sourceKey(ref));
    return item?.text ? [{ ...ref, label: item.label, text: item.text }] : [];
  });
  const kept = new Set(items.map(sourceKey));
  const text = buildSourcesText(items.map((item) => item.text));
  return { text, digest: await sourcesDigest(text), items, dropped: chosen.filter((ref) => !kept.has(sourceKey(ref))) };
}

/** The text to send, only when it is still what the writer previewed. */
export async function loadSourcesText(
  refs: readonly PostSourceRef[],
  actor: SourceActor,
  confirmation: SourcesConfirmation | null | undefined,
  deps: SourceDeps,
  options: Pick<PrivateOptions, "includePrivate"> = {},
): Promise<SourcesResult> {
  const preview = await previewSources(refs, actor, deps, { ...options, edits: confirmation?.edits });
  if (!confirmation) return { status: "unconfirmed", preview };
  return { status: confirmation.digest === preview.digest ? "ok" : "changed", preview };
}

import {
  buildSourcesText,
  finalSourceText,
  isPublicSourceKind,
  MAX_SOURCES,
  POST_SOURCE_KINDS,
  sourceKey,
  sourcesDigest,
  type PostSourceKind,
  type PostSourceRef,
  type SourceOption,
  type SourcesPreview,
} from "@sahan-sac/blog-kit/sources";
import type { z } from "zod";

import type { sourcesConfirmationSchema } from "./schema";

// Listing, previewing and sending Post sources, with the reads injected
// (./readers.ts), so the rules are tested without a database.

/** The signed-in user. `role` is the real role from the session, never a masked one. */
export interface SourceActor {
  id: string;
  email: string;
  role: string;
}

export type SourcesConfirmation = z.infer<typeof sourcesConfirmationSchema>;

export interface SourceDeps {
  /** What the picker may offer of a kind, read from live data. */
  list(kind: PostSourceKind): Promise<SourceOption[]>;
  /** The items among `ids` that qualify for this kind now, with their text. One read however many ids. */
  read(kind: PostSourceKind, ids: readonly string[]): Promise<Array<{ id: string; label: string; text: string }>>;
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

/** The one gate for list, preview and send. #157 admits private kinds for a developer here. */
function mayUse(kind: PostSourceKind, _actor: SourceActor): boolean {
  return isPublicSourceKind(kind);
}

export async function listSources(actor: SourceActor, deps: SourceDeps): Promise<{ options: SourceOption[]; unavailable: PostSourceKind[] }> {
  const unavailable: PostSourceKind[] = [];
  const lists = await Promise.all(
    POST_SOURCE_KINDS.filter((kind) => mayUse(kind, actor)).map(async (kind) => {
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
export async function previewSources(refs: readonly PostSourceRef[], actor: SourceActor, deps: SourceDeps): Promise<SourcesPreview> {
  const chosen = [...new Map(refs.map((ref) => [sourceKey(ref), { kind: ref.kind, id: ref.id }])).values()].slice(0, MAX_SOURCES);

  const idsByKind = new Map<PostSourceKind, string[]>();
  for (const { kind, id } of chosen) {
    if (mayUse(kind, actor)) idsByKind.set(kind, [...(idsByKind.get(kind) ?? []), id]);
  }
  const found = new Map<string, { label: string; text: string }>();
  await Promise.all(
    [...idsByKind].map(async ([kind, ids]) => {
      try {
        for (const { id, label, text } of await deps.read(kind, ids)) found.set(sourceKey({ kind, id }), { label, text: finalSourceText(text) });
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
): Promise<SourcesResult> {
  const preview = await previewSources(refs, actor, deps);
  if (!confirmation) return { status: "unconfirmed", preview };
  return { status: confirmation.digest === preview.digest ? "ok" : "changed", preview };
}

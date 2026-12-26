import type { MediaKind, MediaOrigin } from "@/lib/data/media";

// The library's filters as they stand in the address (?q, ?kind, ?origin,
// ?account), read the same way by the page and by /api/admin/media.

export interface LibraryParams {
  q: string;
  kind: MediaKind | undefined;
  origin: MediaOrigin | undefined;
  account: string | undefined;
}

export const KIND_LABEL: Record<MediaKind, string> = { IMAGE: "Image", VIDEO: "Video", AUDIO: "Audio", DOCUMENT: "Document" };
export const ORIGIN_LABEL: Record<MediaOrigin, string> = { UPLOAD: "Uploads", SITE: "Site files" };

/** A little wider than media-kit's rule for new ids: a file may name an older one. */
const ACCOUNT = /^[\w-]{1,64}$/;
const MAX_QUERY = 100;

const oneOf = <T extends string>(labels: Record<T, string>, value: string): value is T => Object.hasOwn(labels, value);

/** `invalid` names the first parameter whose value is no filter; it is left out of `params`. */
export function readLibraryParams(search: Pick<URLSearchParams, "get">): { params: LibraryParams; invalid: "kind" | "origin" | "account" | null } {
  const kind = search.get("kind") || undefined;
  const origin = search.get("origin") || undefined;
  const account = search.get("account") || undefined;
  const params: LibraryParams = {
    q: (search.get("q") ?? "").trim().slice(0, MAX_QUERY),
    kind: kind && oneOf(KIND_LABEL, kind) ? kind : undefined,
    origin: origin && oneOf(ORIGIN_LABEL, origin) ? origin : undefined,
    account: account && ACCOUNT.test(account) ? account : undefined,
  };
  const invalid = kind !== params.kind ? "kind" : origin !== params.origin ? "origin" : account !== params.account ? "account" : null;
  return { params, invalid };
}

/** The query string for these filters, without the empty ones. */
export function librarySearch(params: LibraryParams): string {
  return new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
}

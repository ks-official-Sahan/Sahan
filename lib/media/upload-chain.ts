import { getMediaKind } from "@sahan-sac/media-kit/config";
import { uploadCandidates, type CandidateState } from "@sahan-sac/media-kit/storage";

import type { UploadChainType } from "@/lib/data/media-upload-chains";

import type { MediaAccount } from "./registry";

// The Upload chains (spec #198): which accounts a new file may go to, in order,
// and why an account is passed over. Pure, and free of server code, so an upload
// and the Upload chain page (in the browser) use the same rules.

/** Every type of upload; "main" is the chain they follow, not a type. */
export type UploadType = Exclude<UploadChainType, "main">;

/** The saved chains, as account ids. A type without one follows the Main upload chain. */
export type UploadChains = Partial<Record<UploadChainType, string[]>>;

/** Why an account in a chain takes no file now. */
export type SkipReason = "unknown" | "read-only" | "not-tested" | "unreadable" | UploadLimit;
/** What keeps an account that is set up from one file. */
export type UploadLimit = "read-only" | "full" | "over-cap";
export type UploadLimits = Readonly<Record<string, UploadLimit>>;

const TYPE_OF_KIND = { IMAGE: "image", DOCUMENT: "document", VIDEO: "video" } as const;

/** The type of a browser upload. Call it with a format validateMediaUpload accepted. */
export function uploadTypeOf(format: string): UploadType {
  const kind = getMediaKind(format);
  if (kind === "AUDIO") throw new Error(`No upload type for ${format}`);
  return TYPE_OF_KIND[kind];
}

/** Chains order panel accounts only: they do not apply while the Environment accounts are the fallback. */
export function chainsApply(uploads: readonly Pick<MediaAccount, "source">[]): boolean {
  return uploads.some((account) => account.source === "panel");
}

/**
 * The accounts in the order they are tried for this type: its own chain, else the
 * Main upload chain, else (no Main chain saved) `uploads` as they are. A chain is
 * used alone: when none of its accounts is usable the result is empty.
 */
export function orderUploads<A extends Pick<MediaAccount, "id" | "source">>(type: UploadType, uploads: readonly A[], chains: UploadChains): A[] {
  const chain = chains[type] ?? chains.main;
  if (!chain || !chainsApply(uploads)) return [...uploads];
  return chain.flatMap((id) => uploads.find((account) => account.id === id) ?? []);
}

/** The accounts that cannot take a file of this size, each with its reason. */
export function limitsOf(accounts: readonly MediaAccount[], sizeBytes: number, state: Pick<CandidateState, "full" | "usedBytes">): UploadLimits {
  return Object.fromEntries(
    accounts.flatMap((account): [string, UploadLimit][] => {
      if (uploadCandidates([account], sizeBytes, state).length > 0) return [];
      return [[account.id, account.readOnly ? "read-only" : state.full?.has(account.id) ? "full" : "over-cap"]];
    }),
  );
}

export function mayTakeFiles(id: string, limits: UploadLimits): boolean {
  return !Object.hasOwn(limits, id);
}

/** A saved account as the page knows it: never its settings or credentials. */
export interface ChainAccount {
  id: string;
  name: string;
  readOnly: boolean;
  testPassed: boolean | null;
}

export interface ChainFacts {
  accounts: readonly ChainAccount[];
  /** Ids the registry lets take new files (registry.uploads). */
  usable: readonly string[];
  limits: UploadLimits;
}

/** The account that takes the next file, and the reason for every account passed over. The others wait their turn. */
export function explainChain(ids: readonly string[], { accounts, usable, limits }: ChainFacts): { next: string | null; skipped: Record<string, SkipReason> } {
  const skipped: Record<string, SkipReason> = {};
  for (const id of ids) {
    const account = accounts.find((each) => each.id === id);
    if (!account) skipped[id] = "unknown";
    else if (account.readOnly) skipped[id] = "read-only";
    else if (!account.testPassed) skipped[id] = "not-tested";
    else if (!mayTakeFiles(id, limits)) skipped[id] = limits[id]!;
    // It passed its test but is missing from the registry: its saved details no longer open.
    else if (!usable.includes(id)) skipped[id] = "unreadable";
  }
  return { next: ids.find((id) => !Object.hasOwn(skipped, id)) ?? null, skipped };
}

import { evaluateCaps } from "@sahan-sac/media-kit/usage";

import type { MediaKind } from "@/lib/data/media";
import type { MediaAccountHealthRow, MediaFileList, MediaStatFile, MediaStatsRepo, MediaStorageGroup } from "@/lib/data/media-stats";

import { KIND_LABEL } from "./library-params";

// The Media overview's figures and the words for them. Pure apart from the
// reads handed to loadMediaOverview. No type here has a field for a
// credential, a hint, an address or a service's error: the page is open to
// people who may only view media.

export const UPLOAD_DAYS = 30;
const LIST_SIZE = 8;

const KIND_TEXT: Record<MediaKind, string> = { IMAGE: "Images", VIDEO: "Videos", DOCUMENT: "Documents", AUDIO: "Audio" };
const SITE_STORE = "Stored with the site";

const UNITS = ["bytes", "KB", "MB", "GB", "TB"];

/** Decimal units, as the services count: R2's free 10 GB is 10,000,000,000 bytes. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  // 999.95 would print as "1,000.0".
  while (value >= 999.95 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString("en", { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${bytes === 1 ? "byte" : UNITS[unit]}`;
}

export const countText = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

function percentText(part: number, whole: number): string {
  const percent = whole > 0 ? (part / whole) * 100 : 0;
  return percent > 0 && percent < 1 ? "less than 1%" : `${Math.round(percent)}%`;
}

/** An Environment account as the page needs it: no name of its own, so its id stands in. */
export interface EnvironmentAccount {
  id: string;
  capBytes: number | null;
  readOnly: boolean;
}

export interface Share {
  /** The account id or the kind, as the library's filter takes it; empty for files stored with the site. */
  key: string;
  name: string;
  files: number;
  bytes: number;
  /** The bar in words: size, files and part of the whole. */
  text: string;
}

export interface StorageOverview {
  files: number;
  bytes: number;
  byAccount: Share[];
  byKind: Share[];
}

export interface AccountHealth {
  id: string;
  name: string;
  source: "panel" | "environment";
  readOnly: boolean;
  /** Null for an Environment account, which has no saved test. */
  test: "passed" | "failed" | "none" | null;
  testedAt: Date | null;
  recordedBytes: number | null;
  measuredBytes: number | null;
  measuredAt: Date | null;
  /** Null when the recorded figure could not be read, so nearness to the cap is not known. */
  state: "ok" | "warning" | "full" | null;
  /** Each cap in use, as a bar and in words. */
  caps: Array<{ kind: "storage" | "credits"; used: number; cap: number; text: string }>;
  creditsUnknown: boolean;
}

export interface MediaOverviewData {
  /** Null marks a part that could not be read; the others still stand. */
  storage: StorageOverview | null;
  uploads: { total: number; days: Array<{ day: string; uploads: number }> } | null;
  largest: MediaStatFile[] | null;
  unused: MediaFileList | null;
  withoutAlt: MediaFileList | null;
  accounts: AccountHealth[] | null;
  /** Account names by id, for the file lists. */
  names: Record<string, string>;
}

function shares(groups: readonly MediaStorageGroup[], total: number, keyOf: (group: MediaStorageGroup) => string, nameOf: (key: string) => string): Share[] {
  const sums = new Map<string, { files: number; bytes: number }>();
  for (const group of groups) {
    const sum = sums.get(keyOf(group)) ?? { files: 0, bytes: 0 };
    sums.set(keyOf(group), { files: sum.files + group.files, bytes: sum.bytes + group.bytes });
  }
  return [...sums]
    .map(([key, sum]) => ({ key, name: nameOf(key), ...sum, text: `${formatBytes(sum.bytes)} in ${countText(sum.files, "file")}, ${percentText(sum.bytes, total)} of the total` }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

/** `names` is null when the accounts could not be read; ids stand in then. */
export function storageOverview(groups: readonly MediaStorageGroup[], names: ReadonlyMap<string, string> | null): StorageOverview {
  const bytes = groups.reduce((sum, group) => sum + group.bytes, 0);
  const accountName = (id: string) => (id === "" ? SITE_STORE : (names?.get(id) ?? (names ? `${id} (no longer set up)` : id)));
  return {
    files: groups.reduce((sum, group) => sum + group.files, 0),
    bytes,
    byAccount: shares(groups, bytes, (group) => group.accountId ?? "", accountName),
    byKind: shares(groups, bytes, (group) => group.kind, (kind) => KIND_TEXT[kind as MediaKind]),
  };
}

/** Panel accounts first, then the Environment accounts the panel does not hold. `recorded` is null when it could not be read. */
export function accountHealth(rows: readonly MediaAccountHealthRow[], environment: readonly EnvironmentAccount[], recorded: ReadonlyMap<string, number> | null): AccountHealth[] {
  const build = (row: MediaAccountHealthRow, source: AccountHealth["source"]): AccountHealth => {
    const recordedBytes = recorded ? (recorded.get(row.id) ?? 0) : null;
    const verdict = evaluateCaps({ recordedBytes: recordedBytes ?? 0, measuredBytes: row.measuredBytes, capBytes: row.storageCapBytes, creditsUsed: row.creditsUsed, creditCap: row.creditCap });
    const caps: AccountHealth["caps"] = [];
    const known = recordedBytes !== null || row.measuredBytes !== null;
    if (row.storageCapBytes !== null && known) {
      caps.push({ kind: "storage", used: verdict.usedBytes, cap: row.storageCapBytes, text: `${formatBytes(verdict.usedBytes)} of the ${formatBytes(row.storageCapBytes)} storage cap, ${percentText(verdict.usedBytes, row.storageCapBytes)}` });
    }
    if (row.creditCap !== null && row.creditsUsed !== null) {
      caps.push({ kind: "credits", used: row.creditsUsed, cap: row.creditCap, text: `${row.creditsUsed.toLocaleString("en")} of ${row.creditCap.toLocaleString("en")} credits, ${percentText(row.creditsUsed, row.creditCap)}` });
    }
    return {
      id: row.id,
      name: row.name,
      source,
      readOnly: row.readOnly,
      test: source === "environment" ? null : row.testPassed === null ? "none" : row.testPassed ? "passed" : "failed",
      testedAt: row.testedAt,
      recordedBytes,
      measuredBytes: row.measuredBytes,
      measuredAt: row.measuredAt,
      // An unread figure can hide a full account, never clear one that already looks full.
      state: recordedBytes === null && verdict.state === "ok" ? null : verdict.state,
      caps,
      creditsUnknown: verdict.creditsUnknown,
    };
  };
  const inPanel = new Set(rows.map((row) => row.id));
  return [
    ...rows.map((row) => build(row, "panel")),
    ...environment
      .filter((account) => !inPanel.has(account.id))
      .map(({ id, capBytes, readOnly }) =>
        build({ id, name: id, readOnly, storageCapBytes: capBytes, creditCap: null, creditsUsed: null, testedAt: null, testPassed: null, measuredAt: null, measuredBytes: null }, "environment"),
      ),
  ];
}

/** What to call a file: its title, or the last part of its id or address. */
export function fileName(file: Pick<MediaStatFile, "id" | "title" | "publicId" | "url">): string {
  return file.title?.trim() || (file.publicId ?? file.url).split("/").pop() || file.id;
}

/** The kind and the place of a listed file. */
export function fileNote(file: Pick<MediaStatFile, "kind" | "accountId">, names: Record<string, string>): string {
  return `${KIND_LABEL[file.kind]} · ${file.accountId === null ? SITE_STORE : (names[file.accountId] ?? file.accountId)}`;
}

/** Reads every part at once. One that fails is null and reported by name; the rest stand. */
export async function loadMediaOverview(deps: {
  stats: MediaStatsRepo;
  environment: () => Promise<EnvironmentAccount[]>;
  onUnreadable: (part: string, error: unknown) => void;
}): Promise<MediaOverviewData> {
  const attempt = async <T>(part: string, read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      deps.onUnreadable(part, error);
      return null;
    }
  };
  const [groups, days, largest, unused, withoutAlt, accounts] = await Promise.all([
    attempt("storage", () => deps.stats.storageGroups()),
    attempt("uploads", () => deps.stats.uploadsPerDay(UPLOAD_DAYS)),
    attempt("largest", () => deps.stats.largest(LIST_SIZE)),
    attempt("unused", () => deps.stats.unused(LIST_SIZE)),
    attempt("alt text", () => deps.stats.imagesWithoutAlt(LIST_SIZE)),
    attempt("accounts", () => Promise.all([deps.stats.accounts(), deps.environment()])),
  ]);

  const recorded = groups && new Map<string, number>();
  for (const { accountId, bytes } of groups ?? []) if (accountId !== null) recorded!.set(accountId, (recorded!.get(accountId) ?? 0) + bytes);
  const health = accounts && accountHealth(accounts[0], accounts[1], recorded);
  const names = health && new Map(health.map((account) => [account.id, account.name]));
  return {
    storage: groups && storageOverview(groups, names),
    uploads: days && { total: days.reduce((sum, day) => sum + day.uploads, 0), days },
    largest,
    unused,
    withoutAlt,
    accounts: health,
    names: names ? Object.fromEntries(names) : {},
  };
}

import type { MediaKind } from "./media";

// Figures for the Media overview, all from rows already held. Trashing a file
// deletes its media_assets row, so nothing here counts the trash. LOCAL files
// ship with the site and sit on no Media account: their accountId is null.

export interface MediaStorageGroup {
  accountId: string | null;
  kind: MediaKind;
  files: number;
  bytes: number;
}

export interface MediaStatFile {
  id: string;
  title: string | null;
  publicId: string | null;
  url: string;
  kind: MediaKind;
  accountId: string | null;
  sizeBytes: number;
}

/** The first files of a list, and the figures for all of it. */
export interface MediaFileList {
  total: number;
  bytes: number;
  files: MediaStatFile[];
}

/** One Media account without its settings, credentials, hints or failure details. */
export interface MediaAccountHealthRow {
  id: string;
  name: string;
  readOnly: boolean;
  storageCapBytes: number | null;
  creditCap: number | null;
  creditsUsed: number | null;
  testedAt: Date | null;
  testPassed: boolean | null;
  measuredAt: Date | null;
  measuredBytes: number | null;
}

export interface MediaStatsRepo {
  /** Files and bytes per Media account and kind. */
  storageGroups(): Promise<MediaStorageGroup[]>;
  /** One row per UTC day, oldest first, today last. Files registered from the site's own folder are not uploads. */
  uploadsPerDay(days: number): Promise<Array<{ day: string; uploads: number }>>;
  largest(limit: number): Promise<MediaStatFile[]>;
  /** Uploaded files nothing uses, largest first. The site's own files are used by its code, so they are left out. */
  unused(limit: number): Promise<MediaFileList>;
  /** Uploaded images without alt text, newest first. The site's code holds the alt text of its own files. */
  imagesWithoutAlt(limit: number): Promise<MediaFileList>;
  /** Oldest first. */
  accounts(): Promise<MediaAccountHealthRow[]>;
}

import "server-only";

import { LEGACY_ACCOUNT_ID } from "@sahan-sac/media-kit/accounts";

import { fileStore } from "@/lib/media/files";
import { findAccount } from "@/lib/media/storage";

/** The stored file behind a trashed media snapshot: the account that holds it and its id there. */
export interface TrashedFile {
  accountId: string;
  publicId: string;
}

const STORED = new Set(["CLOUDINARY", "S3", "R2"]);

/** The stored file behind a trashed snapshot, if it has one to delete: a media asset's file or a Feedback avatar. */
export function trashedFile(entityType: string, data: unknown): TrashedFile | null {
  if (entityType === "Feedback") {
    const row = (data as { row?: { avatarAccountId?: string | null; avatarPublicId?: string | null } } | null)?.row;
    return row?.avatarAccountId && row.avatarPublicId ? { accountId: row.avatarAccountId, publicId: row.avatarPublicId } : null;
  }
  if (entityType !== "MediaAsset") return null;
  const asset = (data as { asset?: { provider?: string; accountId?: string; publicId?: string | null; origin?: string } } | null)?.asset;
  if (!asset?.provider || !STORED.has(asset.provider) || !asset.publicId) return null;
  // The site's code refers to its own files by address: a purge never takes one.
  if (asset.origin === "SITE") return null;
  // Snapshots taken before accounts existed belong to the legacy Cloudinary account.
  return { accountId: asset.accountId || LEGACY_ACCOUNT_ID, publicId: asset.publicId };
}

/**
 * Deletes a purged asset's file from the account that holds it, and only
 * there. Throws when the account is no longer configured or refuses, so the
 * snapshot stays and the purge is retried instead of orphaning the file.
 */
export async function deleteTrashedFile(file: TrashedFile): Promise<void> {
  const account = await findAccount(file.accountId);
  if (!account) throw new Error(`Storage account ${file.accountId} is not configured`);
  if (!(await fileStore(account).remove(file.publicId))) throw new Error(`Storage account ${file.accountId} refused the delete`);
}

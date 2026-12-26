import "server-only";

import type { CloudinaryAccount } from "@sahan-sac/media-kit/accounts";
import type { CloudinaryAssetPage, CloudinaryListedAsset } from "@sahan-sac/media-kit/cloudinary";
import { StorageError } from "@sahan-sac/media-kit/storage";

import { audit } from "@/lib/admin/audit";
import type { withTx } from "@/lib/data";
import type { NewSiteFile } from "@/lib/data/media";
import { SITE_ASSETS, SITE_CLOUD } from "@/lib/image-loader.mjs";

import { holdAccount } from "./hold";
import type { MediaAccount } from "./registry";

// The site's own photos and music (scripts/upload-assets.mjs) as library rows,
// read from the site/ folder on Cloudinary. One step reads one listing page and
// saves it, so no step comes near the function limit; the caller goes on with
// `next`. Rows are matched by provider, account and public id, and none is ever
// removed, so a repeat or an interrupted run is safe.

export const SITE_FOLDER = "site/";

export interface SiteSyncStep {
  /** Music is under Cloudinary's `video` type. */
  type: "image" | "video";
  cursor: string | null;
}

export type SiteSyncResult =
  | { ok: true; added: number; checked: number; next: SiteSyncStep | null }
  /** no_account: no Media account has the site's cloud. refused: it does, and its keys were not accepted. */
  | { ok: false; error: "no_account" | "refused" | "unavailable" };

export interface SiteSyncDeps {
  accounts(): Promise<readonly MediaAccount[]>;
  /** Ids of the accounts that already hold site files. */
  holders(): Promise<readonly string[]>;
  list(account: CloudinaryAccount, step: SiteSyncStep): Promise<CloudinaryAssetPage>;
  withTx: typeof withTx;
}

const AUDIO_FORMATS = new Set(["mp3", "m4a", "aac", "wav", "ogg", "flac"]);

/** The library row for one listed file, or null for a file outside site/. */
export function siteFileRow(asset: CloudinaryListedAsset, accountId: string): NewSiteFile | null {
  if (!asset.public_id.startsWith(SITE_FOLDER)) return null;
  const slash = asset.public_id.lastIndexOf("/");
  const words = asset.public_id.slice(slash + 1).replace(/[-_]+/g, " ").trim();
  const createdAt = new Date(asset.created_at);
  const image = asset.resource_type === "image";
  return {
    provider: "CLOUDINARY",
    accountId,
    kind: image ? "IMAGE" : AUDIO_FORMATS.has(asset.format) ? "AUDIO" : "VIDEO",
    // The address the site's code uses (assetUrl, trackUrl), not the listing's: a thumbnail then never makes a new transformation.
    url: `${SITE_ASSETS}${image ? "image" : "video"}/upload/v1/${asset.public_id}${image ? "" : `.${asset.format}`}`,
    publicId: asset.public_id,
    format: asset.format,
    width: asset.width ?? null,
    height: asset.height ?? null,
    sizeBytes: asset.bytes,
    title: words.charAt(0).toUpperCase() + words.slice(1),
    alt: image ? "" : null,
    folder: asset.public_id.slice(0, slash),
    ...(Number.isFinite(createdAt.getTime()) ? { createdAt } : {}),
  };
}

export async function syncSiteFilesStep(step: SiteSyncStep, actor: { id: string; email: string }, deps: SiteSyncDeps): Promise<SiteSyncResult> {
  const [accounts, holders] = await Promise.all([deps.accounts(), deps.holders()]);
  const matching = accounts.filter((account): account is Extract<MediaAccount, { provider: "cloudinary" }> => account.provider === "cloudinary" && account.cloudName === SITE_CLOUD);
  // Two accounts can name the same cloud: stay with the one that has the files, or every file would be listed twice.
  const account = matching.find(({ id }) => holders.includes(id)) ?? matching[0];
  if (!account) return { ok: false, error: "no_account" };

  let page: CloudinaryAssetPage;
  try {
    page = await deps.list(account, step);
  } catch (error) {
    return { ok: false, error: error instanceof StorageError && error.kind === "auth" ? "refused" : "unavailable" };
  }

  const files = page.assets.flatMap((asset) => siteFileRow(asset, account.id) ?? []);
  const added =
    files.length === 0
      ? 0
      : await deps.withTx(async (tx) => {
          await holdAccount(tx, account);
          const changed = await tx.media.registerSiteFiles(files);
          if (changed > 0) {
            await audit({ action: "media.site_synced", actor, entityType: "MediaAsset", after: { accountId: account.id, type: step.type, added: changed } }, tx);
          }
          return changed;
        });

  const next: SiteSyncStep | null = page.nextCursor ? { type: step.type, cursor: page.nextCursor } : step.type === "image" ? { type: "video", cursor: null } : null;
  return { ok: true, added, checked: files.length, next };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { TAGS } from "@/lib/cache/tags";
import { repos, withTx } from "@/lib/data";
import { log } from "@/lib/log";
import {
  deleteMedia as deleteMediaService,
  registerUpload as registerUploadService,
  updateMediaMetadata as updateMediaService,
  type DeleteMediaResult,
} from "@/lib/media/service";
import { syncSiteFilesStep, SITE_FOLDER, type SiteSyncResult } from "@/lib/media/site-files";
import { cloudinaryFor, forgetUsage, mediaStorage } from "@/lib/media/storage";
import { forgetKept } from "@/lib/neon/kept";

// Server actions for media operations. Each authorizes first, then the permission,
// then calls the service layer.

export async function registerUpload(
  publicId: string,
  folder: string,
  alt?: string,
  accountId?: string,
  resourceType?: "image" | "video"
): Promise<{ ok: boolean; error?: string; asset?: { id: string; url: string } }> {
  const auth = await authorizeAction("uploadMedia");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (typeof publicId !== "string" || typeof folder !== "string" || (accountId !== undefined && typeof accountId !== "string") || (resourceType !== undefined && resourceType !== "image" && resourceType !== "video")) {
    return { ok: false, error: "The upload details were not readable." };
  }

  const result = await registerUploadService({ publicId, folder, alt, accountId, resourceType }, auth.user);
  if (result.ok) {
    revalidatePath("/admin/media");
    revalidatePath("/admin/media/library");
  }
  return result;
}

export async function updateMedia(
  mediaId: string,
  alt: string | null | undefined,
  title: string | null | undefined,
  tags: string[] | undefined
): Promise<{ ok: boolean; error?: string }> {
  const auth = await authorizeAction("uploadMedia");
  if (!auth.ok) return { ok: false, error: auth.error };

  const result = await updateMediaService(
    {
      mediaId,
      alt,
      title,
      tags,
    },
    auth.user
  );

  if (result.ok) {
    revalidatePath("/admin/media");
    revalidatePath("/admin/media/library");
    revalidatePath(`/admin/media/${mediaId}`);
  }
  return result;
}

export async function deleteMedia(mediaId: string): Promise<DeleteMediaResult> {
  const auth = await authorizeAction("deleteMedia");
  if (!auth.ok) return { ok: false, error: auth.error };

  const result = await deleteMediaService(mediaId, auth.user);
  if (result.ok) {
    await forgetKept(TAGS.mediaLinks);
    revalidatePath("/admin/media");
    revalidatePath("/admin/media/library");
    revalidatePath(`/admin/media/${mediaId}`);
  }
  return result;
}

const siteSyncStep = z.object({ type: z.enum(["image", "video"]), cursor: z.string().min(1).max(2000).nullable() });

export type SiteSyncState = SiteSyncResult | { ok: false; error: "not_allowed" | "invalid" | "unexpected" };

/** One step of "Sync site files" (lib/media/site-files.ts). The caller sends `next` back until it is null. */
export async function syncSiteFilesAction(input: unknown): Promise<SiteSyncState> {
  const auth = await authorizeAction("manageMediaAccounts");
  if (!auth.ok) return { ok: false, error: "not_allowed" };
  const step = siteSyncStep.safeParse(input);
  if (!step.success) return { ok: false, error: "invalid" };
  try {
    const result = await syncSiteFilesStep(step.data, auth.user, {
      accounts: async () => (await mediaStorage()).accounts,
      holders: () => repos.media.siteAccountIds(),
      list: (account, { type, cursor }) => cloudinaryFor(account).listAssets({ prefix: SITE_FOLDER, resourceType: type, cursor: cursor ?? undefined }),
      withTx,
    });
    if (result.ok && result.added > 0) {
      forgetUsage();
      revalidatePath("/admin/media");
      revalidatePath("/admin/media/library");
    }
    return result;
  } catch (error) {
    log.error("site file sync failed", { error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "unexpected" };
  }
}

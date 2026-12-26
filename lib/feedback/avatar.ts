import "server-only";

import sharp from "sharp";
import { withFailover } from "@sahan-sac/media-kit/storage";

import type { FeedbackAvatar, NewFeedbackAvatar } from "@/lib/data/feedback";
import { fileStore } from "@/lib/media/files";
import { candidatesFor, findAccount, markFull } from "@/lib/media/storage";
import { log } from "@/lib/log";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_SIZE = 256;
const FOLDER = "feedback";

/** JPEG, PNG or WebP by their first bytes, whatever the browser claims. Pure, so it is unit-tested. */
export function sniffImage(bytes: Uint8Array): "jpeg" | "png" | "webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return "png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

/**
 * Decodes, auto-rotates and re-encodes to a 256px square WebP. Re-encoding
 * drops EXIF/GPS and proves the bytes are a real image. The pixel limit stops
 * a decompression bomb. Null when the file is not a usable image.
 */
export async function normalizeAvatar(bytes: Uint8Array): Promise<Buffer | null> {
  if (bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES || !sniffImage(bytes)) return null;
  try {
    return await sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" })
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Stores a normalized avatar on the first account with room in the avatars' Upload chain. */
export async function storeAvatar(webp: Buffer): Promise<NewFeedbackAvatar> {
  const { account, value } = await withFailover(
    await candidatesFor("avatar", webp.length),
    (target) => fileStore(target).put({ bytes: webp, format: "webp", contentType: "image/webp", folder: FOLDER }),
    { onFull: (target) => markFull(target), onProblem: (message, meta) => log.warn(message, meta) },
  );
  return { accountId: account.id, publicId: value.publicId, url: value.url, panel: account.source === "panel" };
}

/** Best effort: a file left behind is only wasted space, never a broken page. */
export async function removeAvatar(avatar: Pick<FeedbackAvatar, "accountId" | "publicId">): Promise<void> {
  const account = await findAccount(avatar.accountId);
  if (!account) return;
  try {
    await fileStore(account).remove(avatar.publicId, "image");
  } catch (error) {
    log.warn("feedback avatar remove failed", { publicId: avatar.publicId, error: error instanceof Error ? error.message : String(error) });
  }
}

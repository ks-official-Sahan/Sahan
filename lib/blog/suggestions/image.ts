import type { PromptImage } from "@sahan-sac/ai-core/guard";
import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";

import type { Repos } from "@/lib/data/repos";
import { assetUrl } from "@/lib/image-loader.mjs";

// The picture an image description is written from. Only a picture in the media
// library is read, from the address saved there: an address in the request is
// used to look the picture up and is never fetched.

const TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"] satisfies Array<PromptImage["mimeType"]>;
/** Under Claude's 5 MB limit once written as base64. */
const MAX_BYTES = 3_500_000;
const TIMEOUT_MS = 8_000;

export interface LibraryImageDeps {
  media: Pick<Repos["media"], "find" | "findByUrl">;
  /** A path on this site as a full address, for pictures shipped with it. */
  absoluteUrl: (path: string) => Promise<string>;
  fetch?: typeof fetch;
}

export async function loadLibraryImage(ref: { mediaId?: string; src: string }, deps: LibraryImageDeps): Promise<{ ok: true; image: PromptImage } | { ok: false; error: string }> {
  const asset = ref.mediaId ? await deps.media.find(ref.mediaId) : await deps.media.findByUrl(ref.src);
  if (!asset || asset.kind !== "IMAGE") return { ok: false, error: "Only images from the media library can be described." };

  const address = assetUrl(asset.url);
  const url = address.startsWith("/") ? await deps.absoluteUrl(address) : cloudinaryImageUrl(address, { width: 1024, format: "jpg" });
  const unreadable = { ok: false as const, error: "This image could not be read. Write its description by hand." };
  try {
    const response = await (deps.fetch ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!response.ok || !TYPES.includes(mimeType) || Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) {
      await response.body?.cancel();
      return unreadable;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return unreadable;
    return { ok: true, image: { mimeType: mimeType as PromptImage["mimeType"], base64: bytes.toString("base64") } };
  } catch {
    return unreadable;
  }
}

// next/image loader: local photos come from Cloudinary when the build uploaded them
// (scripts/cloud-assets.mjs), else from copies resized once at build into public/w/
// (scripts/resize-photos.mjs), since Vercel's own resizer is metered. Cloudinary URLs
// get a width transform from Cloudinary itself; any other src goes out unchanged.
import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";

/** Folders in public/ whose photos are resized and uploaded. */
export const DIRS = ["me", "works"];
/** Source formats resized; every copy is written as .webp. */
export const EXT = /\.(webp|png|jpe?g)$/i;
/** next.config's deviceSizes: the widths a photo sized in vw can ask for. */
export const DEVICE_WIDTHS = [384, 768, 1280, 1920];
/** Widths made for each photo; 128 is for the small round portraits. */
export const WIDTHS = [128, ...DEVICE_WIDTHS];

/** Base URL of the uploaded photos; empty when this build serves its own copies. next.config sets it. */
const PHOTO_CDN = process.env.PHOTO_CDN ?? "";
const LOCAL = new RegExp(`^/((?:${DIRS.join("|")})/[^/]+)${EXT.source}`, "i");

const made = (width) => WIDTHS.find((x) => x >= width) ?? WIDTHS.at(-1);

/** The copy on this site, for when Cloudinary does not answer. */
export function localLoader({ src, width }) {
  const m = LOCAL.exec(src);
  return m ? `/w/${m[1]}-${made(width)}.webp` : cloudinaryImageUrl(src, { width });
}

export function photoLoader({ src, width }, cdn = PHOTO_CDN) {
  const m = cdn && LOCAL.exec(src);
  // The same few widths as the local copies: each new width is a transformation Cloudinary counts.
  return m ? cloudinaryImageUrl(`${cdn}/${m[1]}`, { width: made(width) }) : localLoader({ src, width });
}

/** True when a failed photo has another copy to try. */
export const hasLocalCopy = (src) => PHOTO_CDN !== "" && LOCAL.test(src);

/** A tiny copy of a Cloudinary photo to show blurred while it loads; undefined for any other source. */
export function tinyCopy(src) {
  const url = cloudinaryImageUrl(src, { width: 24 });
  return url === src ? undefined : url;
}

export default function loader({ src, width }) {
  return photoLoader({ src, width });
}

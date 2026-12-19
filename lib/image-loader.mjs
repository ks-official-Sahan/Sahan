// next/image loader: local photos are resized once at build (scripts/resize-photos.mjs)
// into public/w/, since Vercel's own resizer is metered. Cloudinary URLs get a width
// transform from Cloudinary itself; any other src (buckets, GitHub, svg) goes out unchanged.
import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";

/** Folders in public/ whose photos are resized. */
export const DIRS = ["me", "works"];
/** Source formats resized; every copy is written as .webp. */
export const EXT = /\.(webp|png|jpe?g)$/i;
/** Widths made for each photo; also next.config's deviceSizes. */
export const WIDTHS = [384, 768, 1280, 1920];

const LOCAL = new RegExp(`^/((?:${DIRS.join("|")})/[^/]+)${EXT.source}`, "i");

export default function loader({ src, width }) {
  const m = LOCAL.exec(src);
  if (!m) return cloudinaryImageUrl(src, { width });
  const w = WIDTHS.find((x) => x >= width) ?? WIDTHS.at(-1);
  return `/w/${m[1]}-${w}.webp`;
}

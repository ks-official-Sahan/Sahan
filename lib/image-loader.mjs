// The site's own photos and music live on Cloudinary, not in the repo (scripts/upload-assets.mjs).
// The code names a photo by its short path, "/works/meto.webp", and this file turns that into its
// address. As the next/image loader it also asks Cloudinary for the right width, since Vercel's
// own resizer is metered; any src that is not on Cloudinary goes out unchanged.
import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";

/** The Cloudinary account that holds the site's assets. Public: it is in every image address. */
export const SITE_CLOUD = "ybby0van";
const HOST = "https://res.cloudinary.com";
/** Every address of the account starts with this. */
export const SITE_ASSETS = `${HOST}/${SITE_CLOUD}/`;

/** The first part of a short path. */
export const DIRS = ["me", "works", "mascots"];
export const EXT = /\.(webp|png|jpe?g)$/i;
export const AUDIO = /\.mp3$/i;
/** next.config's deviceSizes: the widths a photo sized in vw can ask for. */
export const DEVICE_WIDTHS = [384, 768, 1280, 1920];
/** The only widths asked for: each new one is a transformation Cloudinary counts. 128 is for the small round portraits. */
export const WIDTHS = [128, ...DEVICE_WIDTHS];

const SHORT = new RegExp(`^/((?:${DIRS.join("|")})/[^/]+)${EXT.source}`, "i");

/** A short path as its Cloudinary original; any other src unchanged. */
export function assetUrl(src) {
  const m = SHORT.exec(src);
  return m ? `${SITE_ASSETS}image/upload/v1/site/${m[1]}` : src;
}

const SITE_PHOTO = `${SITE_ASSETS}image/upload/v1/site/`;

/** A photo at the smallest of WIDTHS that covers `width`. */
export const photoUrl = (src, width) => cloudinaryImageUrl(assetUrl(src), { width: assetUrl(src).startsWith(SITE_PHOTO) ? (WIDTHS.find((x) => x >= width) ?? WIDTHS.at(-1)) : width });

/** The address of "/aud/<name>.mp3". */
export const trackUrl = (src) => `${SITE_ASSETS}video/upload/v1/site${src}`;

/** A tiny copy of a Cloudinary photo to show blurred while it loads; undefined for any other source, and for the site's photos, whose previews are in the page. */
export function tinyCopy(src) {
  const url = cloudinaryImageUrl(src, { width: 24 });
  return url === src ? undefined : url;
}

export default function loader({ src, width }) {
  return photoUrl(src, width);
}

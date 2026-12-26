// Media constraints and configuration. Pure data and pure functions, no
// secrets and no database access, so the picker in the browser can import it
// too to validate a file before it uploads.

// Mirrors prisma/schema.prisma's `enum MediaKind` exactly, so an app value
// assigned to or from the Prisma-generated type typechecks without a cast.
export type MediaKind = "IMAGE" | "VIDEO" | "DOCUMENT" | "AUDIO";

const IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp", "avif", "gif"] as const;
const DOCUMENT_FORMATS = ["pdf"] as const;
const VIDEO_FORMATS = ["mp4", "webm"] as const;

export const MEDIA_CONFIG = {
  images: {
    formats: IMAGE_FORMATS,
    maxSizeMB: 8,
    maxSizeBytes: 8 * 1024 * 1024,
  },
  documents: {
    formats: DOCUMENT_FORMATS,
    maxSizeMB: 10,
    maxSizeBytes: 10 * 1024 * 1024,
  },
  videos: {
    formats: VIDEO_FORMATS,
    maxSizeMB: 100,
    maxSizeBytes: 100 * 1024 * 1024,
  },
  // Allowed widths for signed /media delivery
  allowedWidths: [200, 400, 600, 800, 1000, 1200, 1600] as const,
  // Allowed JPEG/WebP quality levels
  allowedQualities: [70, 75, 80, 85, 90, 95] as const,
} as const;

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  pdf: "application/pdf",
  mp4: "video/mp4",
  webm: "video/webm",
};

/**
 * The Content-Type a file of `format` is stored and served with, or null for
 * a format the library does not take. Chosen from the extension, never from
 * the browser's own guess, so a bucket never serves a file as something else.
 */
export function contentTypeFor(format: string): string | null {
  return CONTENT_TYPES[format.toLowerCase()] ?? null;
}

export function getMediaKind(format: string): MediaKind {
  const lower = format.toLowerCase();
  if (IMAGE_FORMATS.includes(lower as (typeof IMAGE_FORMATS)[number])) return "IMAGE";
  if (DOCUMENT_FORMATS.includes(lower as (typeof DOCUMENT_FORMATS)[number])) return "DOCUMENT";
  if (VIDEO_FORMATS.includes(lower as (typeof VIDEO_FORMATS)[number])) return "VIDEO";
  throw new Error(`Unsupported format: ${format}`);
}

export function validateMediaFormat(format: string, kind: MediaKind): boolean {
  const lower = format.toLowerCase();
  if (kind === "IMAGE") return IMAGE_FORMATS.includes(lower as (typeof IMAGE_FORMATS)[number]);
  if (kind === "DOCUMENT") return DOCUMENT_FORMATS.includes(lower as (typeof DOCUMENT_FORMATS)[number]);
  if (kind === "VIDEO") return VIDEO_FORMATS.includes(lower as (typeof VIDEO_FORMATS)[number]);
  return false;
}

export function getMaxSizeBytes(kind: MediaKind): number {
  if (kind === "VIDEO") return MEDIA_CONFIG.videos.maxSizeBytes;
  return kind === "IMAGE" ? MEDIA_CONFIG.images.maxSizeBytes : MEDIA_CONFIG.documents.maxSizeBytes;
}

export type ProjectPlatform = "android" | "ios" | "web" | "web-admin";

export type ProjectCategory =
  | "product"
  | "freelance"
  | "contract"
  | "internship"
  | "internal";

// Where the project stands today, so a visitor is never sent to a dead end.
export type ProjectStatus =
  | "live"
  | "demo"
  | "upcoming"
  | "unpublished"
  | "offline"
  | "private";

export type ProjectLinkKind =
  | "website"
  | "webapp"
  | "playstore"
  | "appstore"
  | "demo"
  | "casestudy"
  | "facebook"
  | "youtube"
  /** Same site on a second host (e.g. Vercel). Promoted to primary while the main link is down. */
  | "mirror";

export interface ProjectLink {
  kind: ProjectLinkKind;
  url: string;
  /** Overrides the default label for the kind, e.g. "Developer page". */
  label?: string;
}

export interface LinkHealth {
  /** false only when the host is unreachable, errors (5xx) or the page is gone (404/410). */
  up: boolean;
  checkedAt: string;
  /** The site allows being shown in an iframe here (no X-Frame-Options, frame-ancestors allows us). */
  embed?: boolean;
}

export interface ProjectImage {
  /** Local path under /public. Remote images are copied in, never hot-linked. */
  src: string;
  alt: string;
  /** "contain" for phone mockups that must not be cropped. Default "cover". */
  fit?: "cover" | "contain";
  /** Backdrop behind a "contain" image, matched to the image's own background. */
  background?: string;
  /** CSS object-position for "cover", to keep the useful part in frame. */
  position?: string;
  /** A tiny data: URL shown blurred while the image loads. Added on read, never stored. */
  preview?: string;
  /** Set when the image was chosen from the media library, not typed in by hand. */
  mediaId?: string;
}

export interface Project {
  slug: string;
  title: string;
  tagline: string;
  description: string;
  role: string;
  organization?: string;
  organizationUrl?: string;
  category: ProjectCategory;
  status: ProjectStatus;
  platforms?: ProjectPlatform[];
  tech?: string[];
  /** First entry is the primary "visit" action. */
  links?: ProjectLink[];
  image?: ProjectImage;
  /** Extra screenshots shown on the project page. */
  gallery?: ProjectImage[];
  /** Last public link check, keyed by link URL. Absent until the check has run. */
  linkHealth?: Record<string, LinkHealth>;
  year: string;
  featured?: boolean;
  /** false hides the live site preview. Absent means on. */
  livePreview?: boolean;
  /** ISO timestamp of the last CMS edit (sitemap lastmod). Absent on file defaults. */
  updatedAt?: string;
}

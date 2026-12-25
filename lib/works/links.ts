import { Identity } from "@/config/site";
import type { Project, ProjectLink } from "@/types/project";

// Helpers over one Work. Apart from contents/projects.ts so client components
// that use them do not put the whole project list in the browser bundle.

// "Datalake Creative Ltd" becomes "Datalake Creative"; no organization means
// it was a freelance engagement.
export const teamOf = (project: Project) =>
  (project.organization ?? "Freelance").replace(/\s+(PVT\s+)?Ltd\.?$/i, "");

export type ResolvedLink = ProjectLink & { down: boolean };

// Links in display order with the last health check applied. A link is down
// only when the check said so; never checked counts as up. When the main
// link is down and a mirror is up, the mirror leads, so the first working
// link is always the primary action on the card, the dialog and the page.
export function resolveLinks(project: Pick<Project, "links" | "linkHealth">): ResolvedLink[] {
  const links = (project.links ?? []).map((link) => ({ ...link, down: project.linkHealth?.[link.url]?.up === false }));
  const first = links[0];
  if (!first?.down) return links;
  const mirror = links.find((link) => link.kind === "mirror" && !link.down);
  return mirror ? [mirror, ...links.filter((link) => link !== mirror)] : links;
}

// The first working link is the primary action, so the card and the dialog agree.
export const primaryLink = (project: Project) => resolveLinks(project).find((link) => !link.down);

const PREVIEWABLE = new Set(["website", "webapp", "demo", "mirror"]);
/** A site he built for a client, and nothing else: its page is titled "<Project> website". */
export const isWebsiteOnly = (project: Pick<Project, "category" | "platforms" | "links">) =>
  project.category !== "product" &&
  project.platforms?.length === 1 &&
  project.platforms[0] === "web" &&
  (project.links ?? []).some((link) => link.kind === "website");

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** The page about the developer on this Work's own site, unless the Work already links to one. */
export function developerPageOf(project: Pick<Project, "links">): string | undefined {
  const links = project.links ?? [];
  if (links.some((link) => link.url.includes("/developer"))) return undefined;
  const hosts = new Set(links.map((link) => hostOf(link.url)));
  return Identity.developerPages.find((url) => hosts.has(hostOf(url)));
}

// The first working site link whose headers allow an iframe here, for the live preview.
// None when the Work has its live preview switched off.
export const previewLink = (project: Pick<Project, "links" | "linkHealth" | "livePreview">) =>
  resolveLinks(project).find(
    (link) => project.livePreview !== false && !link.down && PREVIEWABLE.has(link.kind) && project.linkHealth?.[link.url]?.embed === true
  );

// Kept apart from nav.ts so the client nav can import it without pulling the
// whole nav config (labels, links, icons) into the browser bundle.

export const ADMIN_HOME = "/admin";
/** The AI overview: its sub-pages (providers, chains, ...) are other pages, so it matches only itself. */
export const AI_HOME = "/admin/ai";
export const AI_ACTIVITY = "/admin/ai/activity";
export const AI_BLOG = "/admin/ai/blog";
export const AI_TOPICS = "/admin/ai/topics";
export const AI_PROVIDERS = "/admin/ai/providers";
export const AI_CHAINS = "/admin/ai/chains";
export const AI_HISTORY = "/admin/ai/history";

/** Active state of a nav link: exact for the dashboard and the AI overview, prefix for sections. */
export function isActive(pathname: string, href: string): boolean {
  if (href === ADMIN_HOME || href === AI_HOME) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

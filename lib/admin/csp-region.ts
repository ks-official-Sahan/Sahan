/**
 * Admin pages fall into CSP regions with different `frame-src` lists: the
 * Monitoring pages frame each Product's live site (`https:`), every other admin
 * page keeps the short list. A document keeps the CSP it was loaded with, so a
 * client-side navigation across regions must become a full load.
 */
export type CspRegion = "monitoring" | "default";

export function cspRegion(pathname: string): CspRegion {
  return /^\/admin\/monitoring(\/|$)/.test(pathname) ? "monitoring" : "default";
}

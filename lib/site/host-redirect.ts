// Which requests leave a domain that is attached to the deployment but is not
// one of the site's own (SITE_URLS and the defaults): they get a redirect to
// the active site domain, so every page has one public address. Pure, so the
// rules are unit tested; proxy.ts supplies the request and the environment.

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;

export interface HostRedirectInput {
  method: string;
  pathname: string;
  /** Request hostname, without the port. */
  host: string;
  /** The site's own origins (siteUrlCandidates). */
  siteOrigins: readonly string[];
  /** This deployment's own Vercel hostnames (VERCEL_URL, VERCEL_BRANCH_URL): never redirected. */
  deploymentHosts: readonly (string | undefined)[];
  /** Only production redirects; previews and local runs serve every host. */
  production: boolean;
}

export function shouldRedirectHost({ method, pathname, host, siteOrigins, deploymentHosts, production }: HostRedirectInput): boolean {
  if (!production || !host) return false;
  // Pages only: a POST cannot follow a redirect safely, and /api/* has machine
  // callers (cron, webhooks, the health probe) bound to the URL they were given.
  if (method !== "GET" && method !== "HEAD") return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  const name = host.toLowerCase();
  if (LOCAL_HOST.test(name)) return false;
  if (deploymentHosts.some((entry) => entry?.toLowerCase() === name)) return false;
  return !siteOrigins.some((origin) => {
    try {
      return new URL(origin).hostname === name;
    } catch {
      return false;
    }
  });
}

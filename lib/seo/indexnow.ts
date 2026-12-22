import "server-only";

import { after } from "next/server";

import { Projects } from "@/contents/projects";
import { getAllIndexablePosts } from "@/lib/blog/queries";
import type { InvalidationPlan } from "@/lib/cache/plan";
import { getProjects } from "@/lib/collections";
import { isIndexableProject } from "@/lib/seo/copy";
import { log } from "@/lib/log";
import { siteUrl } from "@/lib/site-url";

// IndexNow: tells Bing and every other participating search engine about a
// changed URL immediately, instead of waiting for the next crawl. Ported
// from the same pattern in ValoremAdminPanel's lib/indexnow.ts, scoped down
// to this site's actual routes, including each project page under /works.
//
// The key doubles as the filename of its own proof file: public/<key>.txt
// must contain exactly the key. IndexNow verifies ownership by fetching
// https://<site>/<key>.txt and comparing it to the key in the ping payload.

const STATIC_ROUTES = ["", "/about", "/works", "/updates", "/feedback", "/cv", "/contact"] as const;

export function absoluteSiteUrl(path: string, origin: string): string {
  const base = origin.replace(/\/$/, "");
  if (!path || path === "/") return base;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalized}`;
}

function indexNowKey(): string {
  return (process.env.INDEXNOW_KEY ?? "").trim();
}

export function isIndexNowConfigured(): boolean {
  return indexNowKey().length > 0;
}

/** Every public URL this site actually serves: the static pages plus every published post. */
export async function collectIndexableUrls(): Promise<string[]> {
  const [origin, posts, projects] = await Promise.all([siteUrl(), getAllIndexablePosts(), getProjects(Projects)]);
  const staticUrls = STATIC_ROUTES.map((route) => absoluteSiteUrl(route, origin));
  const projectUrls = projects.filter((project) => isIndexableProject(project.status)).map((project) => absoluteSiteUrl(`/works/${project.slug}`, origin));
  const postUrls = posts.map((post) => absoluteSiteUrl(`/updates/${post.slug}`, origin));

  return [...new Set([...staticUrls, ...projectUrls, ...postUrls])];
}

export interface IndexNowEndpointResult {
  name: "bing" | "indexnow.org";
  ok: boolean;
  status: number | null;
}

export interface IndexNowPingResult {
  configured: boolean;
  submitted: number;
  endpoints: IndexNowEndpointResult[];
}

/** Submits `urls` to both Bing's and indexnow.org's IndexNow endpoints. */
export async function pingIndexNowWithStatus(urls: string[]): Promise<IndexNowPingResult> {
  const key = indexNowKey();
  if (!key) return { configured: false, submitted: 0, endpoints: [] };

  const unique = [...new Set(urls.map((url) => url.trim()).filter(Boolean))].slice(0, 10_000);
  if (unique.length === 0) return { configured: true, submitted: 0, endpoints: [] };

  const origin = (unique[0] ? new URL(unique[0]).origin : await siteUrl()).replace(/\/$/, "");
  const host = new URL(origin).hostname;
  const body = JSON.stringify({
    host,
    key,
    keyLocation: `${origin}/${key}.txt`,
    urlList: unique,
  });

  const requests: Array<{ name: IndexNowEndpointResult["name"]; url: string }> = [
    { name: "bing", url: "https://www.bing.com/indexnow" },
    { name: "indexnow.org", url: "https://api.indexnow.org/indexnow" },
  ];

  const settled = await Promise.allSettled(
    requests.map(({ url }) =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(8_000),
      })
    )
  );

  const endpoints: IndexNowEndpointResult[] = settled.map((result, index) => {
    const name = requests[index]!.name;
    if (result.status === "rejected") return { name, ok: false, status: null };
    const status = result.value.status;
    return { name, ok: status >= 200 && status < 300, status };
  });

  return { configured: true, submitted: unique.length, endpoints };
}

/** The public pages among an invalidation's paths: no API, Markdown copies, feeds or route patterns. */
export function changedPages(plan: InvalidationPlan): string[] {
  return plan.paths.filter((entry): entry is string => typeof entry === "string" && !/^\/(?:api|md)(?:\/|$)|[.[]/.test(entry));
}

/** Tells IndexNow about the pages a content change refreshed, after the response. Never throws. */
export function notifyIndexNow(plan: InvalidationPlan): void {
  const pages = changedPages(plan);
  if (pages.length === 0 || process.env.NODE_ENV !== "production" || !isIndexNowConfigured()) return;
  try {
    after(async () => {
      try {
        const origin = await siteUrl();
        const { endpoints } = await pingIndexNowWithStatus(pages.map((path) => absoluteSiteUrl(path, origin)));
        const failed = endpoints.filter((endpoint) => !endpoint.ok);
        if (failed.length > 0) log.warn("indexnow ping refused", { failed });
      } catch (error) {
        log.warn("indexnow ping failed", { error: String(error) });
      }
    });
  } catch {
    // Outside a request (a script): there is no response to send after.
  }
}

/**
 * Confirms the public key file matches INDEXNOW_KEY, so a misconfigured or
 * missing public/<key>.txt is visible before it silently makes every ping
 * fail ownership verification. Never returns the key itself.
 */
export async function checkIndexNowKeyFile(fetchImpl: typeof fetch = fetch): Promise<{
  configured: boolean;
  ok: boolean;
  detail: string;
}> {
  const key = indexNowKey();
  if (!key) return { configured: false, ok: false, detail: "Not configured" };

  try {
    const response = await fetchImpl(`${await siteUrl()}/${key}.txt`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return { configured: true, ok: false, detail: `Key file HTTP ${response.status}` };
    const body = (await response.text()).trim();
    if (body !== key) return { configured: true, ok: false, detail: "Key file content does not match INDEXNOW_KEY" };
    return { configured: true, ok: true, detail: "Key file reachable and matches" };
  } catch {
    return { configured: true, ok: false, detail: "Key file unreachable" };
  }
}

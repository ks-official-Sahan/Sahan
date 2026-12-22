import type { ProjectRepo } from "@/lib/data/collections";
import type { CheckResult } from "@/lib/monitoring/types";
import type { LinkHealth } from "@/types/project";

// Daily check of every published project's public links, so a project page
// never sends a visitor to a dead site and a mirror can stand in for it.
//
// "Down" must be certain, because it hides a button: only a missing host, a
// refused connection, a bad certificate, a 404/410 or a 5xx count. A timeout,
// a reset or a bot wall (401/403/429) says nothing about real visitors, so it
// keeps the last known state. A first "down" is checked once more before it
// is believed, so one flaky response never flips a link.

export type LinkHealthMap = Record<string, LinkHealth>;
type Check = (url: string) => Promise<CheckResult>;

const DOWN_CODES = /^(ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY)/;
// A check can take ~23 s (10 s timeout, 3 s wait, 10 s recheck); 16 at once keeps
// ~45 links inside the route's 60 s. shortcut: raise this or batch writes past ~45 links.
const CONCURRENCY = 16;
const RECHECK_DELAY_MS = 3_000;

/**
 * Whether a page may be shown in an iframe on `origins` (the portfolio's own
 * domains): no X-Frame-Options, and a frame-ancestors list (if any) that
 * names one of them or allows any https origin.
 */
export function embeddable(headers: Headers, origins: string[]): boolean {
  if (headers.has("x-frame-options")) return false;
  const policy = /frame-ancestors([^;]*)/i.exec(headers.get("content-security-policy") ?? "");
  if (!policy) return true;
  const sources = policy[1].trim().split(/\s+/);
  return sources.some((source) => {
    if (source === "*" || source === "https:") return true;
    const wild = /^https:\/\/\*\.(.+)$/.exec(source);
    return origins.some((origin) =>
      wild ? new URL(origin).hostname.endsWith(`.${wild[1]}`) : origin.replace(/\/$/, "") === source.replace(/\/$/, "")
    );
  });
}

/** true = up, false = certainly down, undefined = can't tell (keep the last state). */
export function verdict(result: CheckResult): boolean | undefined {
  if (result.ok) return true;
  const http = /^HTTP (\d{3})/.exec(result.message);
  if (http) {
    const status = Number(http[1]);
    if (status === 404 || status === 410 || (status >= 500 && status < 600)) return false;
    return true; // 401/403/429, LinkedIn's 999 and friends: the site answered, it just turned the bot away.
  }
  return DOWN_CODES.test(result.message) ? false : undefined;
}

type Judged = { up: boolean | undefined; headers?: Headers };

async function judge(url: string, check: Check, wait: (ms: number) => Promise<void>): Promise<Judged> {
  let result = await check(url);
  if (verdict(result) === false) {
    await wait(RECHECK_DELAY_MS);
    result = await check(url);
  }
  return { up: verdict(result), headers: result.headers };
}

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await run(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function linkHealthJob(deps: {
  repo: Pick<ProjectRepo, "listLinks" | "setLinkHealth">;
  check: Check;
  /** The portfolio's own origins, for the iframe-embedding check. */
  origins?: string[];
  now?: () => Date;
  wait?: (ms: number) => Promise<void>;
}): Promise<{ checked: number; down: number; changed: number; skipped: number }> {
  const now = deps.now ?? (() => new Date());
  const wait = deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const rows = await deps.repo.listLinks();

  // One check per URL, even when two projects share it.
  const urls = [...new Set(rows.flatMap((row) => linkUrls(row.links)))];
  const results = new Map<string, Judged>();
  await pool(urls, CONCURRENCY, async (url) => {
    results.set(url, await judge(url, deps.check, wait));
  });

  let changed = 0;
  let skipped = 0;
  for (const row of rows) {
    const previous = (row.linkHealth ?? {}) as LinkHealthMap;
    const next: LinkHealthMap = {};
    let dirty = false;
    for (const url of linkUrls(row.links)) {
      const { up, headers } = results.get(url) ?? { up: undefined };
      const before = previous[url];
      // Unknown headers (a down or failed check) keep the last embed answer.
      const embed = headers && deps.origins ? embeddable(headers, deps.origins) : before?.embed;
      if (up === undefined || (up === before?.up && embed === before?.embed)) {
        if (before) next[url] = before;
        continue;
      }
      next[url] = { up, checkedAt: now().toISOString(), ...(embed === undefined ? {} : { embed }) };
      dirty = true;
    }
    // A link removed from the project drops out of the map too.
    if (Object.keys(previous).some((url) => !(url in next))) dirty = true;
    if (dirty) {
      // Saved since it was read: skip it, the next daily run checks it again.
      if (await deps.repo.setLinkHealth(row.id, next, row.updatedAt)) changed++;
      else skipped++;
    }
  }

  const down = [...results.values()].filter((judged) => judged.up === false).length;
  return { checked: urls.length, down, changed, skipped };
}

function linkUrls(links: unknown): string[] {
  if (!Array.isArray(links)) return [];
  return links.flatMap((link) => (typeof link?.url === "string" ? [link.url] : []));
}

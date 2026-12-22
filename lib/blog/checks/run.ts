import { checkPost, linksToFetch, type CheckablePost, type CheckFinding, type CheckRules, type CheckResult } from "@sahan-sac/blog-kit/checks";

import { verdict } from "@/lib/cron/link-health";
import type { CheckResult as FetchResult } from "@/lib/monitoring/types";

/** Links fetched in one check, all at the same time. */
export const MAX_LINKS = 20;

/** The rule check: everything it needs from outside comes in as `deps`, so it runs without a database, network or AI. */
export async function runPostCheck(
  post: CheckablePost,
  deps: { rules: CheckRules; fetchLink: (url: string) => Promise<FetchResult> }
): Promise<CheckResult> {
  const links = linksToFetch(post, deps.rules);
  const fetched = await Promise.all(
    links.slice(0, MAX_LINKS).map(async ({ href, url }): Promise<CheckFinding[]> => {
      const result = await deps.fetchLink(url);
      if (result.ok) return [];
      const place = { field: "content" as const, href };
      return verdict(result) === false
        ? [{ kind: "broken-link", message: `Broken link (${result.message}): ${url}`, place }]
        : [{ kind: "unchecked-link", message: `Could not check (${result.message}): ${url}`, place }];
    })
  );
  const skipped = links.slice(MAX_LINKS);
  const overLimit: CheckFinding[] = skipped.length
    ? [{ kind: "unchecked-link", message: `Could not check ${skipped.length} more: one check covers ${MAX_LINKS} links.`, place: { field: "content", href: skipped[0].href } }]
    : [];
  return { findings: [...checkPost(post, deps.rules), ...fetched.flat(), ...overLimit] };
}

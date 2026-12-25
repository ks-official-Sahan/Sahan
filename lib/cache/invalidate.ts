import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";

import { notifyIndexNow } from "@/lib/seo/indexnow";
import { notifyContentChanged } from "@/lib/webhooks/dispatch";

import { purgeRedisTag } from "./cached";
import type { InvalidationPlan } from "./plan";
import { purgeTags, retryPurge } from "./purge";
import { PURGE_NOTICE_COOKIE } from "./purge-notice";

function revalidate(tags: readonly string[], paths: InvalidationPlan["paths"]): void {
  for (const tag of tags) revalidateTag(tag, "max");
  for (const entry of paths) {
    if (typeof entry === "string") revalidatePath(entry);
    else revalidatePath(entry.path, entry.type);
  }
}

/** Tells the admin, and purges again after the response: a page rebuilt meanwhile may hold the old value for a day. */
async function recover(failed: readonly string[], tags: readonly string[], paths: InvalidationPlan["paths"]): Promise<void> {
  try {
    (await cookies()).set(PURGE_NOTICE_COOKIE, "1", { path: "/admin", maxAge: 60, sameSite: "lax" });
  } catch {
    // Not an admin's request (a job's after() callback, a script): nobody to tell.
  }
  try {
    after(async () => {
      if (await retryPurge(failed, purgeRedisTag)) revalidate(tags, paths);
    });
  } catch {
    // Outside a request: the failure is already logged.
  }
}

/**
 * Applies an invalidation plan. Call it from a Server Action or a Route
 * Handler only: revalidateTag and revalidatePath do not work in Client
 * Components or the proxy. Await it before returning the action's result.
 *
 * Order matters. cached.ts's Redis read-through layer is purged first (a new
 * generation per tag), and only then are the Next tags and paths revalidated.
 * Revalidating first would let a regeneration that starts in between read the
 * pre-purge Redis value and write it back into the data cache for a full
 * revalidate window. The purge is one parallel Redis round trip, bounded to
 * 1.5 s (setShared in lib/cache/redis.ts), so a hung request cannot hold a
 * save open. When it fails the Next revalidation still runs, the admin is told
 * (./purge-notice.ts), and the purge and revalidation run again after the
 * response.
 *
 * Tags use the "max" profile (stale-while-revalidate): the old page keeps being
 * served while the new one builds, so a database blip during regeneration never
 * blanks the public site. `{ expire: 0 }` is deliberately not used for public
 * tags (docs/plan/admin-cms-adr.md, section 5.1 and R16).
 */
export async function invalidate(plan: InvalidationPlan): Promise<void> {
  const tags = [...new Set(plan.tags)];
  const failed = await purgeTags(tags, purgeRedisTag);
  revalidate(tags, plan.paths);
  if (failed.length > 0) await recover(failed, tags, plan.paths);
  // Headless consumers get the same refresh as a signed "content.changed"
  // webhook, sent after the response (lib/webhooks/dispatch.ts).
  notifyContentChanged(plan);
  notifyIndexNow(plan);
}

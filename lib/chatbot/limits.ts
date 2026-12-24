import type { limit as rateLimit, LimitName, LimitResult } from "@/lib/cache/ratelimit";

// Who a chat request counts for, before anything is read or asked: the IP, else the
// signed visitor cookie, else one bucket for everyone. A caller that keeps no cookie
// would otherwise be new each time and could use up the whole site's daily replies.
// shortcut: a caller with many IPs, or one that collects a cookie per shared request, still
// gets a bucket for each; ask for Turnstile before the first message if that happens.

export interface ChatCaller {
  /** Hashed. Null when no trusted proxy names it. */
  ipKey: string | null;
  /** From a cookie whose signature was checked, never an id made for this request. */
  visitorId: string | null;
}

/** The first limit that refuses the request, or null. */
export async function chatCallerLimit({ ipKey, visitorId }: ChatCaller, limit: typeof rateLimit): Promise<LimitResult | null> {
  const caller = ipKey ?? visitorId;
  const buckets: [LimitName, string][] = caller ? [["chat:ip", caller], ["chat:day", caller]] : [["chat:anon", "everyone"]];
  for (const [name, key] of buckets) {
    const result = await limit(name, key);
    if (!result.ok) return result;
  }
  return null;
}

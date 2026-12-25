import { pinnedFetch } from "@/lib/monitoring/pinned-fetch";
import { assertHttpUrl, resolvePublicAddresses, UnsafeTargetError } from "@/lib/monitoring/ssrf";

// Saved addresses (spec 5.1): https only, and a host that resolves only to public
// addresses. Checked on save and again before use; a pass is remembered for a few
// minutes. A refusal is never remembered, so a fixed DNS name works at once.

type Lookup = (host: string) => Promise<string[]>;

const ADDRESS_PASS_TTL_MS = 5 * 60_000;

/** A check function: resolves when the address is safe to use, throws UnsafeTargetError otherwise. */
export function createAddressCheck(lookup?: Lookup, now: () => number = Date.now, ttlMs = ADDRESS_PASS_TTL_MS): (raw: string) => Promise<void> {
  const passed = new Map<string, number>();
  return async (raw) => {
    const url = assertHttpUrl(raw);
    if (url.protocol !== "https:") throw new UnsafeTargetError("Only https addresses are allowed");
    const key = url.origin;
    const until = passed.get(key);
    if (until !== undefined && until > now()) return;
    await resolvePublicAddresses(url.hostname, lookup);
    passed.set(key, now() + ttlMs);
  };
}

/**
 * A fetch for provider calls. A request to a saved address resolves the host
 * now, connects only to the public addresses found, and refuses a redirect (a
 * 3xx is an error). Every other request is unchanged. `base` is for tests.
 */
export function guardedFetch(savedOrigins: ReadonlySet<string>, base?: typeof fetch, lookup?: Lookup): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (!savedOrigins.has(url.origin)) return (base ?? fetch)(input, init);
    const addresses = await resolvePublicAddresses(url.hostname, lookup);
    const response = base ? await base(input, { ...init, redirect: "manual" }) : await pinnedFetch(addresses, input, init);
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("redirect refused for a saved address");
    }
    return response;
  }) as typeof fetch;
}

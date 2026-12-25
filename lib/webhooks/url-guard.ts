import { isIP } from "node:net";

import { isPrivateAddress } from "@/lib/monitoring/ssrf";

// SSRF guard for webhook URLs: https only, no credentials, no internal host
// names or addresses. Every delivery checks it again, resolves the host, and
// connects only to the public addresses it resolved to, never following a
// redirect (lib/webhooks/deliver.ts).

const INTERNAL_HOST = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;
const URL_MAX = 2048;

/** A host name or address that only means something inside a private network (before DNS). */
export function isInternalHost(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "");
  return INTERNAL_HOST.test(bare) || (isIP(bare) !== 0 && isPrivateAddress(bare));
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

/** Why this URL cannot receive webhooks, or null when it can (before DNS). */
export function webhookUrlProblem(raw: string): string | null {
  if (raw.length > URL_MAX) return "The URL is too long.";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Enter a full URL, starting with https://.";
  }
  if (url.protocol !== "https:") return "Webhook URLs must use https://.";
  if (url.username || url.password) return "Put credentials in the signature check, not in the URL.";
  const host = hostOf(url);
  if (INTERNAL_HOST.test(host)) return "Webhooks cannot go to an internal host.";
  if (isIP(host) && isPrivateAddress(host)) return "Webhooks cannot go to a private address.";
  return null;
}

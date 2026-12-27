import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";

export class UnsafeTargetError extends Error {}

const BLOCKED_IPV4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
];
// "::/96" (IPv4-compatible, with :: and ::1), 6to4, Teredo and both NAT64 prefixes carry an IPv4 address a gateway may deliver.
const BLOCKED_IPV6 = ["::/96", "fc00::/7", "fe80::/10", "ff00::/8", "64:ff9b::/96", "64:ff9b:1::/48", "2001::/32", "2001:db8::/32", "2002::/16"];

const blocklist = new BlockList();
for (const cidr of BLOCKED_IPV4) {
  const [network, bits] = cidr.split("/");
  blocklist.addSubnet(network, Number(bits), "ipv4");
}
for (const cidr of BLOCKED_IPV6) {
  const [network, bits] = cidr.split("/");
  blocklist.addSubnet(network, Number(bits), "ipv6");
}

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 4) return blocklist.check(ip, "ipv4");

  // URL rewrites "::ffff:127.0.0.1" to hex form "::ffff:7f00:1", so the hex form is what gets matched.
  let host: string;
  try {
    host = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  } catch {
    return true;
  }
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!mapped) return blocklist.check(host, "ipv6");
  const hi = parseInt(mapped[1], 16);
  const lo = parseInt(mapped[2], 16);
  return blocklist.check([hi >> 8, hi & 255, lo >> 8, lo & 255].join("."), "ipv4");
}

const defaultLookup = async (host: string) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** The system resolver has no timeout of its own; a stalled one must not hold a check slot. */
export const LOOKUP_TIMEOUT_MS = 5_000;

export async function resolvePublicAddresses(
  host: string,
  lookup: (host: string) => Promise<string[]> = defaultLookup,
  timeoutMs = LOOKUP_TIMEOUT_MS,
): Promise<string[]> {
  const bare = host.replace(/^\[(.*)\]$/, "$1");
  let addresses: string[];
  if (isIP(bare)) {
    addresses = [bare];
  } else {
    try {
      let timer: NodeJS.Timeout | undefined;
      const stalled = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("lookup timed out")), timeoutMs);
      });
      addresses = await Promise.race([lookup(bare), stalled]).finally(() => clearTimeout(timer));
    } catch {
      throw new UnsafeTargetError("Host does not resolve");
    }
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new UnsafeTargetError("Host resolves to a private address");
  }
  return addresses;
}

export function assertHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTargetError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeTargetError("Only http and https URLs are allowed");
  }
  if (url.username || url.password) {
    throw new UnsafeTargetError("URLs with credentials are not allowed");
  }
  return url;
}

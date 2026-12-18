import { cacheLife } from "next/cache";

import { siteUrl } from "@/lib/site-url";

// RFC 9116 security.txt: where to report a vulnerability. Contact and Expires
// are the two required fields. The contact is the public contact page, so no
// private address is published here.

const VALID_FOR_DAYS = 180;

/**
 * RFC 9116 recommends an Expires less than a year ahead. Cached so the file can
 * be prerendered; refreshed daily and never served more than 30 days old, so
 * the date read is always at least 150 days ahead.
 */
async function expiresAt(): Promise<string> {
  "use cache";
  cacheLife({ stale: 3600, revalidate: 86_400, expire: 30 * 86_400 });
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  return new Date(midnight.getTime() + VALID_FOR_DAYS * 86_400_000).toISOString();
}

function securityTxt(origin: string, expires: string): string {
  return [
    `Contact: ${origin}/contact`,
    `Expires: ${expires}`,
    "Preferred-Languages: en",
    `Canonical: ${origin}/.well-known/security.txt`,
    "",
  ].join("\n");
}

export async function GET() {
  const [origin, expires] = await Promise.all([siteUrl(), expiresAt()]);
  return new Response(securityTxt(origin, expires), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

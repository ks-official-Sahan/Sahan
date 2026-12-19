// Whether a site lets this admin panel show it in an <iframe>. A browser that
// is refused shows a blank frame and tells the page nothing, so the answer is
// read from the site's own response headers on the server instead.

/** Origins that match one CSP frame-ancestors source expression. */
function sourceMatches(source: string, origin: URL): boolean {
  const value = source.toLowerCase();
  if (value === "*") return true;
  if (value === "https:" || value === "http:") return origin.protocol === value;
  const match = /^(?:(https?):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/.exec(value);
  if (!match) return false;
  const [, scheme, wildcard, host, port] = match;
  if (scheme && `${scheme}:` !== origin.protocol) return false;
  if (port && port !== "*" && port !== (origin.port || (origin.protocol === "https:" ? "443" : "80"))) return false;
  return wildcard ? origin.hostname.endsWith(`.${host}`) : origin.hostname === host;
}

/**
 * True when the headers let `embedders` frame the page. CSP frame-ancestors
 * wins over X-Frame-Options, as it does in browsers; SAMEORIGIN never holds
 * here because the admin is never the framed site's origin.
 */
export function framingAllowed(headers: Headers, embedders: readonly string[]): boolean {
  const csp = headers.get("content-security-policy");
  const directive = csp
    ?.split(/[;,]/)
    .map((part) => part.trim().split(/\s+/))
    .find(([name]) => name?.toLowerCase() === "frame-ancestors");
  if (directive) {
    const sources = directive.slice(1);
    if (sources.length === 0 || sources.some((source) => source.toLowerCase() === "'none'")) return false;
    const origins = embedders.map((embedder) => new URL(embedder));
    return origins.some((origin) => sources.some((source) => sourceMatches(source, origin)));
  }
  const xfo = headers.get("x-frame-options")?.trim().toLowerCase();
  return xfo !== "deny" && xfo !== "sameorigin";
}

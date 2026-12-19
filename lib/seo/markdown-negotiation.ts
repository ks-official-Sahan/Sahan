// Markdown for agents: a request whose Accept header prefers text/markdown is
// rewritten by proxy.ts to the page's Markdown twin under /md. Only pages with
// a twin are listed; every other page keeps answering HTML.

// The slug is checked by the /md route (getPostBySlug), the same as the HTML page.
const POST = /^\/updates\/([^/]+)\/?$/;

/** The q-value the Accept header gives `type`, or 0 when absent. */
function quality(accept: string, type: string): number {
  for (const part of accept.split(",")) {
    const [media, ...params] = part.trim().toLowerCase().split(";");
    if (media.trim() !== type) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const value = q ? Number(q.slice(2)) : 1;
    return Number.isFinite(value) ? value : 0;
  }
  return 0;
}

/** True when the client asks for Markdown at least as much as for HTML. */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const markdown = quality(accept, "text/markdown");
  return markdown > 0 && markdown >= quality(accept, "text/html");
}

/** The internal /md path holding `pathname`'s Markdown, or null when it has none. */
export function markdownPath(pathname: string): string | null {
  if (pathname === "/") return "/md";
  const post = POST.exec(pathname);
  return post ? `/md/updates/${post[1]}` : null;
}

/** Headers for a Markdown twin: kept out of the index, pointing at the HTML page. */
export function markdownHeaders(canonical: string): HeadersInit {
  return {
    "Content-Type": "text/markdown; charset=utf-8",
    Vary: "Accept",
    "X-Robots-Tag": "noindex",
    Link: `<${canonical}>; rel="canonical"`,
  };
}

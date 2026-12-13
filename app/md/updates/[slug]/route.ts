import { htmlToMarkdown } from "@sahan-sac/blog-kit/markdown";

import { getPostBySlug, getPostRedirect } from "@/lib/blog/queries";
import { markdownHeaders } from "@/lib/seo/markdown-negotiation";
import { siteUrl } from "@/lib/site-url";

// A post's Markdown twin (proxy.ts rewrites /updates/<slug> here for
// `Accept: text/markdown`). getPostBySlug only returns public posts, with
// contentHtml already re-sanitized on read.
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (!post) {
    const target = await getPostRedirect(slug);
    if (target) return Response.redirect(new URL(`/updates/${target}`, request.url), 308);
    return new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/markdown; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
  }
  const url = `${await siteUrl()}/updates/${post.slug}`;
  const meta = [post.date, `${post.readMinutes} min read`, ...(post.tags.length ? [post.tags.join(", ")] : [])].join(" · ");
  const body = [`# ${post.title}`, "", `> ${post.excerpt.replace(/\s+/g, " ")}`, "", `${meta} · [Web version](${url})`, "", htmlToMarkdown(post.contentHtml), ""].join("\n");
  // Same CDN window as the content API; forPost() purges this path on change.
  return new Response(body, { headers: { ...markdownHeaders(url), "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" } });
}

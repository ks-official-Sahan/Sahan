import { generateLlmsTxt } from "@/lib/seo/llms-txt";
import { markdownHeaders } from "@/lib/seo/markdown-negotiation";
import { siteUrl } from "@/lib/site-url";

// The home page's Markdown twin (proxy.ts rewrites `/` here for
// `Accept: text/markdown`). llms.txt already is the site's Markdown summary.
export async function GET() {
  const [body, origin] = await Promise.all([generateLlmsTxt(), siteUrl()]);
  return new Response(body, { headers: markdownHeaders(origin) });
}

import { siteUrl } from "@/lib/site-url";

// A route handler, not app/robots.ts: Next's MetadataRoute.Robots has no field
// for Content-Signal (contentsignals.org), so the file is written by hand.
//
// AI crawlers/assistants that fetch pages to answer questions or train on the
// open web. The owner wants the public site citable by AI search engines, so
// each is explicitly allowed the same public paths as everyone else. Only
// /api/ is closed, except the public content API that /.well-known/api-catalog
// advertises (the longer Allow wins, RFC 9309 section 2.2.2). /admin is
// deliberately not listed: the admin is a hidden sign-in that answers 404
// until unlocked (proxy.ts), every admin page is noindex, and naming it here
// would only advertise it.
const AI_CRAWLERS = [
  "GPTBot", // OpenAI: crawls for ChatGPT/model training
  "OAI-SearchBot", // OpenAI: ChatGPT web search citations
  "ChatGPT-User", // OpenAI: live browsing invoked from a ChatGPT chat
  "ClaudeBot", // Anthropic: crawls for Claude
  "Claude-SearchBot", // Anthropic: Claude web search citations
  "PerplexityBot", // Perplexity: search index and citations
  "Google-Extended", // Google: Gemini/AI Overviews training and grounding
  "Applebot-Extended", // Apple: Apple Intelligence training
  "CCBot", // Common Crawl: dataset used by many AI labs
  "Bytespider", // ByteDance: crawls for its AI products
];

// Same policy as the allow rules: search, AI answers and training all welcome.
// Repeated in every group, since a bot that matches its own group ignores "*".
const CONTENT_SIGNAL = "Content-Signal: ai-train=yes, search=yes, ai-input=yes";

export async function GET() {
  const origin = await siteUrl();
  const group = (agent: string) => [`User-agent: ${agent}`, CONTENT_SIGNAL, "Allow: /", "Allow: /api/content/", "Disallow: /api/", ""];
  const body = [...group("*"), ...AI_CRAWLERS.flatMap(group), `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

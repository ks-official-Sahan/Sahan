import { Identity, Site, SiteMetadata } from "@/config/site";
import { siteUrl } from "@/lib/site-url";

// humanstxt.org: who built the site, in plain text. Same identity data as the
// Person JSON-LD and llms.txt (config/site.ts), so the three never disagree.
export async function GET() {
  const origin = await siteUrl();
  const body = [
    "/* TEAM */",
    `Developer: ${SiteMetadata.legalName} (${Identity.fullLegalName})`,
    `Also known as: ${Identity.aliases.join(", ")}`,
    `Role: ${Site.myRole} at ${Site.org}`,
    `Location: ${Identity.locationLine}`,
    `Contact: ${Site.email}`,
    `Site: ${origin}`,
    `GitHub: ${Site.gitHubUrl}`,
    "",
    "/* SITE */",
    "Standards: HTML5, CSS3, WCAG 2.2",
    "Components: Next.js, React, TypeScript, Tailwind CSS, Prisma, PostgreSQL",
    "Hosting: Vercel",
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

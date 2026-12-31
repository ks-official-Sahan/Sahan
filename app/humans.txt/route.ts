import { Identity, Site, SiteMetadata } from "@/config/site";
import { getPageContent } from "@/lib/cms/loaders";
import { siteUrl } from "@/lib/site-url";

// humanstxt.org: who built the site, in plain text. Same identity data as the
// Person JSON-LD and llms.txt (the CMS, Site-wide), so the three never disagree.
export async function GET() {
  const [origin, { identity, profiles }] = await Promise.all([siteUrl(), getPageContent("site")]);
  const body = [
    "/* TEAM */",
    `Developer: ${SiteMetadata.legalName} (${Identity.fullLegalName})`,
    `Also known as: ${profiles.aliases.join(", ")}`,
    `Role: ${identity.role} at ${identity.org}`,
    `Location: ${identity.locationLine}`,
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

import "server-only";

import { updateSetting } from "@/lib/settings/service";
import { getProjects, getExperience } from "@/lib/collections";
import { getPostBySlug, getRecentIndexablePosts } from "@/lib/blog/queries";
import { getPageContent } from "@/lib/cms/loaders";
import { Projects } from "@/contents/projects";
import { Experience } from "@/contents/experience";
import { MySkills } from "@/contents/skills";
import { Identity, Site, SiteMetadata } from "@/config/site";
import type { AuthUser } from "@/lib/auth/dal";
import { isIndexableArticle, isIndexableProject } from "@/lib/seo/copy";
import { siteUrl } from "@/lib/site-url";

// llms.txt: a short, curated index in the llmstxt.org shape (H1, one-line
// blockquote, `- [title](url): note` sections) that gives AI crawlers and
// assistant agents a structured summary of the site — same purpose as a
// sitemap, but written for language models instead of URL crawlers.
//
// Persisted in the `seo.llmsTxt` setting when someone regenerates it from
// the admin. The public route always generates, so an older saved copy cannot
// keep sending readers to a host that does not resolve.

function link(origin: string, path: string, title: string, note?: string): string {
  const url = !path || path === "/" ? origin : `${origin}${path.startsWith("/") ? path : `/${path}`}`;
  return `- [${title}](${url})${note ? `: ${note}` : ""}`;
}

/** Same list format as link(), for an already-absolute (external) URL. */
function externalLink(url: string, title: string, note?: string): string {
  return `- [${title}](${url})${note ? `: ${note}` : ""}`;
}

// A curated, representative slice of contents/skills.ts's own skill list
// (the data the /about skills grid renders from), not a hand-written list —
// filtered against the real data so a name here always exists on the site.
// Picked to span frontend/backend/mobile/data/cloud instead of the first N
// in file order, which would be frontend-only (SC1 alone has 16 entries).
const KEY_SKILL_NAMES = [
  "TypeScript",
  "React",
  "Next.js",
  "Node.js",
  "Python",
  "Java",
  "React Native",
  "Flutter",
  "PostgreSQL",
  "MongoDB",
  "Docker",
  "AWS",
  "GraphQL",
  "Prisma",
];

/** Builds fresh llms.txt content from the same data sources the site itself renders. */
export async function generateLlmsTxt(): Promise<string> {
  const origin = await siteUrl();
  const [projects, experience, posts, about, site] = await Promise.all([
    getProjects(Projects),
    getExperience(Experience),
    getRecentIndexablePosts(10),
    // The About page's "Who I Am" bio card — CMS content, editable from the
    // admin, and the same text the /about page itself renders
    // (lib/cms/pages/about.ts's `bento` section). Publishing About's hero or
    // bento section revalidates this file too (lib/cache/plan.ts).
    getPageContent("about"),
    // Role, location, education, accounts and the page description (Site-wide).
    getPageContent("site"),
  ]);
  const { identity, profiles } = site;

  const featured = projects.filter((project) => project.featured && isIndexableProject(project.status));
  const latestRole = experience.find((entry) => entry.current) ?? experience[0];
  const allSkillNames = new Set(
    MySkills.tabs.categories.flatMap((group) => group.skills.map((skill) => skill.name))
  );
  const keySkills = KEY_SKILL_NAMES.filter((name) => allSkillNames.has(name));

  const lines: string[] = [
    `# ${SiteMetadata.title}`,
    "",
    `> ${site.seo.home.description}`,
    "",
    "## Core pages",
    link(origin, "", "Home", "overview, featured work, and current role"),
    link(origin, "/about", "About", "background, skills, and experience timeline"),
    link(origin, "/works", "Works", `${projects.length} projects, each with its own page`),
    link(origin, "/updates", "Updates", "articles and progress notes"),
    link(origin, "/contact", "Contact", "get in touch"),
    link(origin, "/cv", "CV", "printable résumé: experience, skills, projects, and GitHub"),
    "",
    "## Author",
    `${SiteMetadata.author} — ${identity.role} at ${identity.org}, from ${identity.locationLine}. Available for remote work.`,
    `Full name: ${Identity.fullLegalName}. Also known as: ${profiles.aliases.join(", ")}.`,
    `Education: ${identity.education.degree}, ${identity.education.school}.`,
    about.bento.cardDescription,
    ...(keySkills.length > 0 ? [`Key skills: ${keySkills.join(", ")}.`] : []),
    externalLink(`mailto:${Site.email}`, "Email", Site.email),
    externalLink(Site.gitHubUrl, "GitHub", Site.gitHubUser),
    externalLink(identity.orgUrl, identity.org, "current organization"),
    "",
    "## Profiles",
    ...profiles.accounts.map(({ href }) => externalLink(href, new URL(href).hostname.replace(/^www\./, ""))),
    "",
    "## Developer pages on client sites",
    ...Identity.developerPages.map((url) => externalLink(url, new URL(url).hostname.replace(/^www\./, ""), "built by Sahan Sachintha")),
    "",
    "## Hire me",
    "Available for freelance projects: websites, web apps, mobile apps and business systems, from first sketch to production.",
    link(origin, "/contact", "Start a project", "contact form; replies with questions and a rough scope"),
    externalLink(Site.whatsAppUrl, "WhatsApp", "chat directly"),
    externalLink(Site.telegramUrl, "Telegram", "chat directly"),
    "",
  ];

  if (latestRole) {
    lines.push(
      "## Current role",
      `${latestRole.role} at ${latestRole.company}${latestRole.location ? `, ${latestRole.location}` : ""} (${latestRole.period}).`,
      ""
    );
  }

  if (featured.length > 0) {
    lines.push("## Featured projects");
    for (const project of featured) {
      lines.push(link(origin, `/works/${project.slug}`, project.title, project.tagline));
    }
    lines.push("");
  }

  const rest = projects.filter((project) => !project.featured && isIndexableProject(project.status));
  if (rest.length > 0) {
    lines.push("## More projects");
    for (const project of rest) {
      lines.push(link(origin, `/works/${project.slug}`, project.title, project.tagline));
    }
    lines.push("");
  }

  // Short posts need their full text to judge; fetch those in parallel, not one by one.
  const keep = await Promise.all(
    posts.map(async (post) => {
      if (post.readMinutes > 2) return true;
      const full = await getPostBySlug(post.slug);
      return !!full && isIndexableArticle(full.contentText);
    })
  );
  const substantial = posts.filter((_, i) => keep[i]);

  if (substantial.length > 0) {
    lines.push("## Recent updates");
    for (const post of substantial) {
      lines.push(link(origin, `/updates/${post.slug}`, post.title, post.excerpt));
    }
    lines.push("");
  }

  lines.push(
    "## Contact",
    `${Site.email}${Site.phoneDisplay ? ` · ${Site.phoneDisplay}` : ""}`,
    ""
  );

  return lines.join("\n");
}

/** The public llms.txt. Always generated, so links follow the host that answers. */
export async function getLlmsTxtContent(): Promise<string> {
  return generateLlmsTxt();
}

/** Regenerates and persists llms.txt. Caller must already hold `manageSettings`. */
export async function regenerateLlmsTxt(actor: Pick<AuthUser, "id" | "email">): Promise<string> {
  const content = await generateLlmsTxt();
  await updateSetting("seo.llmsTxt", { content, generatedAt: new Date().toISOString() }, actor);
  return content;
}

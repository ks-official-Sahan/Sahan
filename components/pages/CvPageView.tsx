import Link from "next/link";
import { Suspense } from "react";

import PrintButton from "@/components/cv/PrintButton";
import { HomeContainer } from "@/components/home/HomeSection";
import { Site, SiteMetadata } from "@/config/site";
import { MySkills } from "@/contents/skills";
import type { PageContent } from "@/lib/cms/registry";
import { getGitHubStats, getTopRepos } from "@/lib/github";
import { isIndexableProject } from "@/lib/seo/copy";
import type { ExperienceEntry } from "@/types/experience";
import type { Project } from "@/types/project";
import type { SkillCategory } from "@/types/skills";

interface CvPageViewProps {
  content: PageContent<"cv">;
  /** The profile text and the experience labels. */
  about: PageContent<"about">;
  /** Role, location, education and the LinkedIn account. */
  site: PageContent<"site">;
  projects: Project[];
  experience: ExperienceEntry[];
  skillGroups: SkillCategory[] | null;
  origin: string;
}

// Always underlined: a link inside running text must not rely on colour alone (WCAG 1.4.1).
const link = "underline underline-offset-4";
const chip = "rounded-full border border-bBORDERFADE px-2.5 py-0.5 text-xs font-medium opacity-80";
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`cv-${id}`} className="border-b border-bBORDERFADE py-8 last:border-b-0 print:py-4">
      <h2 id={`cv-${id}`} className="mb-4 text-base font-semibold uppercase tracking-[0.14em] text-bICON print:mb-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

// Streams in after the rest of the CV: a slow or failing GitHub API never holds it up.
async function GitHubSection({ title }: { title: string }) {
  const [stats, repos] = await Promise.all([getGitHubStats(), getTopRepos()]);
  const facts = [
    stats.publicRepos !== null && `${stats.publicRepos} public repositories`,
    stats.contributionsLastYear !== null && `${stats.contributionsLastYear} contributions in the last year`,
  ].filter(Boolean);

  return (
    <Section id="github" title={title}>
      <p className="text-[15px] opacity-80">
        <a href={stats.profileUrl} className={link}>
          {bare(stats.profileUrl)}
        </a>
        {facts.map((fact) => ` · ${fact}`)}
      </p>
      {repos.length > 0 && (
        <ul className="mt-4 grid grid-cols-1 gap-3 s640:grid-cols-2 print:grid-cols-2">
          {repos.map((repo) => (
            <li key={repo.name} className="break-inside-avoid text-sm">
              <a href={repo.url} className={`font-semibold ${link}`}>
                {repo.name}
              </a>
              <span className="opacity-70">
                {repo.language && ` · ${repo.language}`}
                {repo.stars > 0 && ` · ${repo.stars}★`}
              </span>
              {repo.description && <p className="mt-0.5 leading-snug opacity-75">{repo.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export default function CvPageView({ content, about, site, projects, experience, skillGroups, origin }: CvPageViewProps) {
  const { experience: labels } = about;
  const { headings, visibility } = content;
  const { identity, profiles } = site;
  const linkedIn = profiles.accounts.find((account) => /(^|\.)linkedin\.com$/.test(new URL(account.href).hostname));
  const typeLabels: Record<string, string> = {
    "full-time": labels.typeLabelFulltime,
    contract: labels.typeLabelContract,
    "part-time": labels.typeLabelParttime,
    internship: labels.typeLabelInternship,
    freelance: labels.typeLabelFreelance,
  };
  const skills = (skillGroups ?? MySkills.tabs.categories).filter((group) => group.skills.length > 0);
  // Shipped work only (live or demo, as in the sitemap), in the works page's order: featured first, then newest.
  const works = projects.filter((project) => isIndexableProject(project.status)).sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || Number(b.year) - Number(a.year));

  return (
    <article id="cv" className="w-full pt-[clamp(6.5rem,12vw,9rem)] print:pt-0">
      <HomeContainer className="max-w-[900px] xl:max-w-[900px] s1920:max-w-[900px] print:max-w-none print:px-0">
        <header className="flex flex-col gap-6 border-b border-bBORDERFADE pb-8 s640:flex-row s640:items-end s640:justify-between print:pb-4">
          <div>
            <h1 className="text-[length:clamp(2.25rem,1.6rem+2.6vw,3.5rem)] font-bold leading-tight print:text-3xl">
              {SiteMetadata.legalName}
            </h1>
            <p className="mt-2 text-lg font-semibold opacity-80">
              {identity.role} · {identity.position}
            </p>
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm opacity-80">
              <li>
                <a href={`mailto:${Site.email}`} className={link}>
                  {Site.email}
                </a>
              </li>
              <li>
                <a href={`tel:${Site.phone}`} className={link}>
                  {Site.phoneDisplay}
                </a>
              </li>
              <li>{identity.location}</li>
              <li>
                <a href={origin} className={link}>
                  {bare(origin)}
                </a>
              </li>
              <li>
                <a href={Site.gitHubUrl} className={link}>
                  {bare(Site.gitHubUrl)}
                </a>
              </li>
              {linkedIn && (
                <li>
                  <a href={linkedIn.href} className={link}>
                    {bare(linkedIn.href)}
                  </a>
                </li>
              )}
            </ul>
          </div>
          <PrintButton />
        </header>

        <Section id="profile" title={headings.profile}>
          <p className="max-w-[70ch] text-[15px] leading-relaxed opacity-85">{about.bento.cardDescription}</p>
        </Section>

        {/* A printed CV leaves out a section with nothing in it. */}
        {experience.length > 0 && (
          <Section id="experience" title={labels.title}>
            <ol className="flex flex-col gap-6 print:gap-3">
              {experience.map((entry) => (
                <li key={`${entry.company}-${entry.period}`} className="break-inside-avoid">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <h3 className="font-semibold">
                      {entry.role} ·{" "}
                      {entry.companyUrl ? (
                        <a href={entry.companyUrl} className={`text-bICON ${link}`}>
                          {entry.company}
                        </a>
                      ) : (
                        entry.company
                      )}
                    </h3>
                    <span className="text-sm tabular-nums opacity-70">{entry.period}</span>
                  </div>
                  <p className="text-sm opacity-70">
                    {[typeLabels[entry.type] ?? entry.type, entry.location].filter(Boolean).join(" · ")}
                  </p>
                  {entry.highlights.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] leading-relaxed opacity-85">
                      {entry.highlights.map((highlight, index) => (
                        <li key={index}>{highlight}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </Section>
        )}

        {visibility.skills && skills.length > 0 && (
          <Section id="skills" title={headings.skills}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[15px] s640:grid-cols-[180px_1fr] print:grid-cols-[150px_1fr]">
              {skills.map((group) => (
                <div key={group.id} className="contents">
                  <dt className="font-semibold">{group.category}</dt>
                  <dd className="opacity-85">{group.skills.map((skill) => skill.name).join(", ")}</dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        {visibility.projects && works.length > 0 && (
          <Section id="projects" title={headings.projects}>
            <ul className="grid grid-cols-1 gap-4 s640:grid-cols-2 print:grid-cols-2 print:gap-3">
              {works.map((project) => (
                <li key={project.slug} className="break-inside-avoid">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/works/${project.slug}`} className={`font-semibold ${link}`}>
                      {project.title}
                    </Link>
                    <span className="text-sm tabular-nums opacity-70">{project.year}</span>
                  </div>
                  <p className="text-sm leading-snug opacity-75">{project.tagline}</p>
                  {project.tech && project.tech.length > 0 && (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label={`${project.title} tech`}>
                      {project.tech.slice(0, 6).map((tech) => (
                        <li key={tech} className={chip}>
                          {tech}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {visibility.github && (
          <Suspense fallback={null}>
            <GitHubSection title={headings.github} />
          </Suspense>
        )}

        {visibility.education && (
          <Section id="education" title={headings.education}>
            <p className="text-[15px] opacity-85">
              {identity.education.degree} — {identity.education.school}, {identity.education.note}
            </p>
          </Section>
        )}
      </HomeContainer>
    </article>
  );
}

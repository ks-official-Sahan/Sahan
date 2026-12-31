import type { Metadata } from "next";
import Photo from "@/components/site/Photo";
import Link from "next/link";
import { notFound } from "next/navigation";

import CoastScene from "@/components/works/CoastScene";
import LivePreview from "@/components/works/LivePreview";
import ProjectLinks from "@/components/works/ProjectLinks";
import ProjectPreview, { platformLabels, StatusBadge } from "@/components/works/ProjectPreview";
import { Projects } from "@/contents/projects";
import { developerPageOf, isWebsiteOnly, previewLink, resolveLinks, teamOf } from "@/lib/works/links";
import { SiteMetadata } from "@/config/site";
import { getPageContent } from "@/lib/cms/loaders";
import { getProjects } from "@/lib/collections";
import { assetUrl } from "@/lib/image-loader.mjs";
import { pageMetadata } from "@/lib/metadata";
import { isIndexableProject, projectPageTitle, roleInSentence } from "@/lib/seo/copy";
import { jsonLdHtml } from "@/lib/seo/json-ld";
import { siteUrl } from "@/lib/site-url";
import { cn } from "@/lib/utils";
import { withPreviews } from "@/lib/works/previews";
import type { Project } from "@/types/project";

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  const projects = await getProjects(Projects);
  // Cache Components refuses an empty list, which an empty projects table
  // (fresh database, e2e) would give. "_" matches no project, so it is a 404.
  return projects.length > 0 ? projects.map((project) => ({ slug: project.slug })) : [{ slug: "_" }];
}

async function projectBySlug(slug: string): Promise<Project | undefined> {
  const projects = await getProjects(Projects);
  return projects.find((project) => project.slug === slug);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = await projectBySlug(slug);
  if (!project) return {};
  const metadata = pageMetadata(`/works/${project.slug}`, {
    // "<Project> developer" is how clients and their visitors search for who built a site.
    title: projectPageTitle(project.title, isWebsiteOnly(project)),
    description: project.description,
  });
  if (isIndexableProject(project.status)) return metadata;
  return { ...metadata, robots: { index: false, follow: true } };
}

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [projects, origin, { identity }] = await Promise.all([getProjects(Projects), siteUrl(), getPageContent("site")]);
  const index = projects.findIndex((item) => item.slug === slug);
  if (!projects[index]) notFound();
  const project = withPreviews(projects[index]);

  const url = `${origin}/works/${project.slug}`;
  const live = previewLink(project);
  const employer = project.organization ? teamOf(project) : "";
  const building = project.status === "upcoming" || project.status === "unpublished";
  const role = roleInSentence(project.role);
  const roleLine = employer ? `${role} at ${employer}` : role;
  const name = isWebsiteOnly(project) ? `${project.title} website` : project.title;
  // The client's own site: the page that this one is about, even when it cannot be shown in a frame.
  const site = resolveLinks(project).find((link) => !link.down && (link.kind === "website" || link.kind === "webapp"));
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: project.title,
      headline: project.tagline,
      description: project.description,
      url,
      dateCreated: project.year,
      inLanguage: "en",
      keywords: project.tech?.length ? project.tech.join(", ") : undefined,
      image: project.image ? new URL(assetUrl(project.image.src), origin).href : undefined,
      sameAs: site?.url,
      author: {
        "@type": "Person",
        "@id": SiteMetadata.personId,
        name: SiteMetadata.legalName,
        url: origin,
        jobTitle: identity.role,
      },
      ...(project.organization
        ? { publisher: { "@type": "Organization", name: project.organization, url: project.organizationUrl } }
        : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: origin },
        { "@type": "ListItem", position: 2, name: "Works", item: `${origin}/works` },
        { "@type": "ListItem", position: 3, name: project.title, item: url },
      ],
    },
  ];

  const next = projects.length > 1 ? projects[(index + 1) % projects.length] : undefined;
  const facts: Array<[string, React.ReactNode]> = [
    ["Role", project.role],
    ["Team", project.organizationUrl ? <a href={project.organizationUrl} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{teamOf(project)}<span className="sr-only"> (opens in a new tab)</span></a> : teamOf(project)],
    ["Year", project.year],
  ];
  const developerPage = developerPageOf(project);
  if (developerPage) {
    facts.push(["Developer page", <a key="developer" href={developerPage} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center break-all underline underline-offset-4">{new URL(developerPage).hostname.replace(/^www\./, "")}<span className="sr-only"> (opens in a new tab)</span></a>]);
  }
  if (project.platforms?.length) facts.push(["Platforms", project.platforms.map((platform) => platformLabels[platform]).join(", ")]);

  return (
    <article className="mx-auto w-full max-w-5xl px-5 pb-16 pt-24 font-medium s640:px-8 s640:pt-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/works" className="inline-flex items-center gap-1.5 opacity-70 hover:opacity-100">
          <span aria-hidden>←</span> Works
        </Link>
      </nav>

      <header className="mt-6 max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={project.status} />
          <span className="text-sm opacity-70">
            {teamOf(project)} · {project.year}
          </span>
        </div>
        <h1 className="mt-4 text-balance text-[length:clamp(2.25rem,1.6rem+2.6vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.035em]">
          {name}
        </h1>
        {/* Says who built it before anything else: this page answers "<project> website developer". */}
        <p className="mt-4 text-pretty text-lg opacity-80 s640:text-xl">
          {project.tagline}. {SiteMetadata.legalName} {building ? "is building" : "built"} {isWebsiteOnly(project) ? `the ${name}` : name} in {project.year} as {roleLine}.
        </p>
        <ProjectLinks project={project} className="mt-8" />
      </header>

      <ProjectPreview
        project={project}
        priority
        className="mt-10 rounded-[24px] border border-bBORDERFADE"
        sizes="(min-width: 1024px) 1024px, 100vw"
      />

      <div className="mt-12 grid gap-10 s768:grid-cols-[minmax(0,1fr)_16rem] s768:gap-16">
        <div className="max-w-[65ch]">
          <h2 className="sr-only">About the project</h2>
          <p className="text-pretty text-lg leading-relaxed">{project.description}</p>
        </div>

        <aside aria-label="Project facts" className="s768:border-l s768:border-bBORDERFADE s768:pl-8">
          <dl className="grid gap-5">
            {facts.map(([term, value]) => (
              <div key={term}>
                <dt className="text-xs font-semibold uppercase tracking-wide opacity-70">{term}</dt>
                <dd className="mt-1 text-[15px]">{value}</dd>
              </div>
            ))}
          </dl>
          {project.tech && project.tech.length > 0 && (
            <div className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide opacity-70">Stack</h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {project.tech.map((name) => (
                  <li key={name} className="rounded-full border border-bBORDERFADE bg-bCHIP px-3 py-1 text-sm">
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {/* The one project with a live piece of its own front end to show. */}
      {project.slug === "lakeview-villa-tangalle" && (
        <figure className="mt-16">
          <div aria-hidden className="coast-scene aspect-[16/9] rounded-[24px] border border-bBORDERFADE">
            <CoastScene />
          </div>
          <figcaption className="mt-3 max-w-[65ch] text-sm opacity-70">
            Live from the villa site&apos;s hero: the bay at Tangalle seen from above. A WebGL2 shader runs three swell trains in over a
            sandbar, breaking into foam and running up wet sand, so no two sets arrive alike.
          </figcaption>
        </figure>
      )}

      {live && <LivePreview url={live.url} title={project.title} />}

      {project.gallery && project.gallery.length > 0 && (
        <section aria-labelledby="gallery-title" className="mt-16">
          <h2 id="gallery-title" className="text-2xl font-semibold tracking-[-0.02em]">
            Screens
          </h2>
          {/* Phone screenshots (fit "contain") sit in narrow portrait tiles; wide screenshots span two columns. */}
          <ul className="mt-6 grid grid-cols-2 gap-4 s640:grid-cols-3 lg:grid-cols-4">
            {project.gallery.map((image) => {
              const phone = image.fit === "contain";
              return (
                <li
                  key={image.src}
                  className={cn(
                    "relative overflow-hidden rounded-[20px] border border-bBORDERFADE bg-bFCARD",
                    phone ? "aspect-[828/1792]" : "col-span-2 aspect-[16/10]"
                  )}
                  style={image.background ? { backgroundColor: image.background } : undefined}
                >
                  <Photo
                    src={image.src}
                    alt={image.alt}
                    preview={image.preview}
                    fill
                    sizes={phone ? "(min-width: 768px) 240px, 50vw" : "(min-width: 768px) 500px, 100vw"}
                    className={cn("photo", !phone && "object-cover")}
                    style={phone ? { objectFit: "contain" } : { objectPosition: image.position }}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <footer className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t border-bBORDERFADE pt-8">
        <Link href="/works" className="btn btn-quiet">
          All projects
        </Link>
        {next && next.slug !== project.slug && (
          <Link href={`/works/${next.slug}`} className="btn btn-quiet arrow-nudge">
            Next: {next.title}
            <span aria-hidden className="arrow-nudge-icon">→</span>
          </Link>
        )}
      </footer>
    </article>
  );
}

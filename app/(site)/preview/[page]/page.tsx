import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import FinalCta from "@/components/home/FinalCta";
import AboutPageView from "@/components/pages/AboutPageView";
import ContactPageView from "@/components/pages/ContactPageView";
import CvPageView from "@/components/pages/CvPageView";
import FeedbackPageView from "@/components/pages/FeedbackPageView";
import { getApprovedFeedback, homeFeedback } from "@/lib/feedback/public";
import HomePageView from "@/components/pages/HomePageView";
import PrivacyRequestPageView from "@/components/pages/PrivacyRequestPageView";
import UpdatesPageView from "@/components/pages/UpdatesPageView";
import WorksPageView from "@/components/pages/WorksPageView";
import { requirePermission } from "@/lib/auth/dal";
import { isCmsPage } from "@/lib/cms/registry";
import { loadPreviewContent } from "@/lib/cms/service";
import { getProjects, getExperience, getServices, getSkills } from "@/lib/collections";
import { getRecentPosts } from "@/lib/blog/queries";
import { getGitHubStats } from "@/lib/github";
import { getGitHubShowcase } from "@/lib/github-feed/public";
import { getPackagesShowcase } from "@/lib/npm/public";
import { siteUrl } from "@/lib/site-url";
import { Projects } from "@/contents/projects";
import { withPreviews } from "@/lib/works/previews";
import { Experience } from "@/contents/experience";

// What visitors would see if every saved draft were published: draft over
// published over the code defaults. It reuses the same page views as the public
// routes, so the preview cannot drift from the site. It lives under (site) to get
// the site's chrome, styles and CSP; the permission check keeps it private and
// the noindex keeps it out of search results. It shows drafts, so it is never cached.


export const metadata: Metadata = {
  title: "Preview",
  robots: { index: false, follow: false },
};

// Drafts behind a signed token, rendered per request: allowed to block, with
// no prerendered shell.
export const instant = false;

export default async function PreviewPage({ params }: { params: Promise<{ page: string }> }) {
  await requirePermission("editPages");
  const { page } = await params;
  if (!isCmsPage(page)) notFound();

  const [home, site, feedbackText] = await Promise.all([loadPreviewContent("home"), loadPreviewContent("site"), loadPreviewContent("feedback")]);
  const [projects, experience, serviceGroups, skillGroups, allFeedback] = await Promise.all([
    getProjects(Projects),
    getExperience(Experience),
    getServices(),
    getSkills(),
    getApprovedFeedback(),
  ]);
  const feedback = homeFeedback(allFeedback);
  const finalCta = <FinalCta key="final-cta" content={home.finalCta} channels={home.channels} />;

  let view: React.ReactNode;
  switch (page) {
    case "home":
      view = <HomePageView content={home} projects={projects} experience={experience} serviceGroups={serviceGroups} skillGroups={skillGroups} feedback={feedback} feedbackText={feedbackText} about={(await loadPreviewContent("about")).visibility} />;
      break;
    case "about": {
      const [about, githubStats, github, packages] = await Promise.all([loadPreviewContent("about"), getGitHubStats(), getGitHubShowcase(), getPackagesShowcase()]);
      view = <AboutPageView content={about} home={home} site={site} githubStats={githubStats} github={github} packages={packages} projects={projects} experience={experience} serviceGroups={serviceGroups} skillGroups={skillGroups} feedback={feedback} feedbackText={feedbackText} />;
      break;
    }
    case "works":
      view = <WorksPageView content={await loadPreviewContent("works")} projects={projects.map(withPreviews)} finalCta={finalCta} skillGroups={skillGroups} feedback={feedback} feedbackText={{ block: feedbackText.block, list: feedbackText.list }} />;
      break;
    case "updates": {
      const posts = (await getRecentPosts(50)).map((post) => ({
        id: post.id,
        slug: post.slug,
        title: post.title,
        date: post.date,
        excerpt: post.excerpt,
        topic: post.topic,
        tags: post.tags,
      }));
      view = <UpdatesPageView content={await loadPreviewContent("updates")} posts={posts} nextCursor={null} finalCta={finalCta} />;
      break;
    }
    case "contact":
      view = <ContactPageView content={await loadPreviewContent("contact")} home={home} location={site.identity.location} />;
      break;
    case "feedback":
      view = <FeedbackPageView content={feedbackText} home={home} items={allFeedback} services={serviceGroups} />;
      break;
    case "cv": {
      const [cv, about, origin] = await Promise.all([loadPreviewContent("cv"), loadPreviewContent("about"), siteUrl()]);
      view = <CvPageView content={cv} about={about} site={site} projects={projects} experience={experience} skillGroups={skillGroups} origin={origin} />;
      break;
    }
    case "privacy-request":
      view = <PrivacyRequestPageView content={await loadPreviewContent("privacy-request")} />;
      break;
    default:
      // "site" has no page of its own: its drafts show in the previews of the pages above.
      // A CMS page added to the registry without a case here 404s instead of rendering blank.
      notFound();
  }

  return (
    <>
      <div
        role="note"
        className="sticky top-0 z-[60] flex flex-wrap items-center justify-between gap-2 bg-amber-400 px-4 py-2 text-sm text-black"
      >
        <span>Preview with your saved drafts. Visitors do not see this until it is published.</span>
        <Link href={`/admin/content/${page}`} className="font-medium underline underline-offset-4">
          Back to the editor
        </Link>
      </div>
      {view}
    </>
  );
}

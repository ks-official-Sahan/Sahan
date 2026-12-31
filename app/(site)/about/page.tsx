import AboutPageView from "@/components/pages/AboutPageView";
import { getPageContent } from "@/lib/cms/loaders";
import { getApprovedFeedback, homeFeedback } from "@/lib/feedback/public";
import { getProjects, getExperience, getServices, getSkills } from "@/lib/collections";
import { getGitHubStats } from "@/lib/github";
import { getGitHubShowcase } from "@/lib/github-feed/public";
import { getPackagesShowcase } from "@/lib/npm/public";
import { Projects } from "@/contents/projects";
import { Experience } from "@/contents/experience";
import { SiteMetadata } from "@/config/site";
import { jsonLdHtml } from "@/lib/seo/json-ld";
import { siteUrl } from "@/lib/site-url";

const About = async () => {
  const [about, home, githubStats, github, packages, projects, experience, serviceGroups, skillGroups, origin, feedback, feedbackText, site] = await Promise.all([
    getPageContent("about"),
    getPageContent("home"),
    getGitHubStats(),
    getGitHubShowcase(),
    getPackagesShowcase(),
    getProjects(Projects),
    getExperience(Experience),
    getServices(),
    getSkills(),
    siteUrl(),
    getApprovedFeedback(),
    getPageContent("feedback"),
    getPageContent("site"),
  ]);
  // ProfilePage points at the shared Person entity (components/seo/JsonLd.tsx) by @id.
  const profilePage = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: `${origin}/about`,
    name: `About ${SiteMetadata.legalName}`,
    mainEntity: { "@id": SiteMetadata.personId },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(profilePage) }} />
      <AboutPageView content={about} home={home} site={site} githubStats={githubStats} github={github} packages={packages} projects={projects} experience={experience} serviceGroups={serviceGroups} skillGroups={skillGroups} feedback={homeFeedback(feedback)} feedbackText={feedbackText} />
    </>
  );
};

export default About;

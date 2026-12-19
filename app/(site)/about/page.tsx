import AboutPageView from "@/components/pages/AboutPageView";
import { getPageContent } from "@/lib/cms/loaders";
import { getProjects, getExperience, getServices, getSkills } from "@/lib/collections";
import { getGitHubStats } from "@/lib/github";
import { getGitHubShowcase } from "@/lib/github-feed/public";
import { Projects } from "@/contents/projects";
import { Experience } from "@/contents/experience";
import { SiteMetadata } from "@/config/site";
import { jsonLdHtml } from "@/lib/seo/json-ld";
import { siteUrl } from "@/lib/site-url";

const About = async () => {
  const [about, home, githubStats, github, projects, experience, serviceGroups, skillGroups, origin] = await Promise.all([
    getPageContent("about"),
    getPageContent("home"),
    getGitHubStats(),
    getGitHubShowcase(),
    getProjects(Projects),
    getExperience(Experience),
    getServices(),
    getSkills(),
    siteUrl(),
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
      <AboutPageView content={about} home={home} githubStats={githubStats} github={github} projects={projects} experience={experience} serviceGroups={serviceGroups} skillGroups={skillGroups} />
    </>
  );
};

export default About;

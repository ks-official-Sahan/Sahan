import type { Metadata } from "next";

import CvPageView from "@/components/pages/CvPageView";
import { Experience } from "@/contents/experience";
import { Projects } from "@/contents/projects";
import { getPageContent } from "@/lib/cms/loaders";
import { sitePageMetadata } from "@/lib/cms/page-metadata";
import { getExperience, getProjects, getSkills } from "@/lib/collections";
import { siteUrl } from "@/lib/site-url";

// The one CV every client site's Developer Profile links to. Built from the same
// loaders as /about (profile, experience, skills) and /works (projects), so a CMS
// publish updates it too (lib/cache/plan.ts lists /cv as their consumer).
export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/cv", "cv");

export default async function CvPage() {
  const [content, about, site, projects, experience, skillGroups, origin] = await Promise.all([
    getPageContent("cv"),
    getPageContent("about"),
    getPageContent("site"),
    getProjects(Projects),
    getExperience(Experience),
    getSkills(),
    siteUrl(),
  ]);
  return <CvPageView content={content} about={about} site={site} projects={projects} experience={experience} skillGroups={skillGroups} origin={origin} />;
}

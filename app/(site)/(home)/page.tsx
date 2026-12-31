import type { Metadata } from "next";
import { getPageContent } from "@/lib/cms/loaders";
import { sitePageMetadata } from "@/lib/cms/page-metadata";
import { getProjects, getExperience, getServices, getSkills } from "@/lib/collections";
import { Projects } from "@/contents/projects";
import { Experience } from "@/contents/experience";
import { getApprovedFeedback, homeFeedback } from "@/lib/feedback/public";
import HomePageView from "@/components/pages/HomePageView";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/", "home");

export default async function Home() {
  const [content, projects, experience, serviceGroups, skillGroups, feedback, feedbackText, about] = await Promise.all([
    getPageContent("home"),
    getProjects(Projects),
    getExperience(Experience),
    getServices(),
    getSkills(),
    getApprovedFeedback(),
    getPageContent("feedback"),
    getPageContent("about"),
  ]);
  return <HomePageView content={content} projects={projects} experience={experience} serviceGroups={serviceGroups} skillGroups={skillGroups} feedback={homeFeedback(feedback)} feedbackText={feedbackText} about={about.visibility} />;
}

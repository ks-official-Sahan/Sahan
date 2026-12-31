import AboutBento from "@/components/about/AboutBento";
import AboutFacts from "@/components/about/AboutFacts";
import AboutHero from "@/components/about/AboutHero";
import ExperienceSection from "@/components/about/ExperienceSection";
import GitHubSection from "@/components/about/GitHubSection";
import PackagesSection from "@/components/about/PackagesSection";
import ServiceSection from "@/components/about/ServiceSection";
import SkillSection from "@/components/about/SkillSection";
import FeedbackSection, { type FeedbackText } from "@/components/home/FeedbackSection";
import FinalCta from "@/components/home/FinalCta";
import { HomeContainer } from "@/components/home/HomeSection";
import ProofStrip from "@/components/home/ProofStrip";
import type { PageContent } from "@/lib/cms/registry";
import type { PublicFeedback } from "@/lib/data/feedback";
import type { GitHubStats } from "@/lib/github";
import type { GitHubShowcase } from "@/lib/github-feed/showcase";
import type { PackagesShowcase } from "@/lib/npm/public";
import type { Project } from "@/types/project";
import type { ExperienceEntry } from "@/types/experience";
import type { ServiceCategory } from "@/types/service";
import type { SkillCategory } from "@/types/skills";
import React from "react";

interface AboutPageViewProps {
  content: PageContent<"about">;
  home: PageContent<"home">;
  site: PageContent<"site">;
  githubStats: GitHubStats;
  /** Null when GitHub is unreachable: the section is left out. */
  github: GitHubShowcase | null;
  /** Null when npm is unreachable, or packages are switched off: the section is left out. */
  packages: PackagesShowcase | null;
  projects: Project[];
  experience: ExperienceEntry[];
  serviceGroups: ServiceCategory[] | null;
  skillGroups: SkillCategory[] | null;
  /** Featured Feedback; empty shows the invitation to write some. */
  feedback: PublicFeedback[];
  feedbackText: FeedbackText;
}

// Story order: who -> proof -> the facts -> the person behind it -> what I do -> what I
// use -> where I have done it -> what I am building now -> what others say ->
// how to reach me.
const AboutPageView = ({ content, home, site, githubStats, github, packages, projects, experience, serviceGroups, skillGroups, feedback, feedbackText }: AboutPageViewProps) => {
  const { visibility: show } = content;
  return (
    <div className="w-full overflow-clip font-medium">
      <AboutHero content={content} channels={home.channels} identity={site.identity} />
      <HomeContainer className="mt-10">
        <ProofStrip content={home.proof} projects={projects} skillGroups={skillGroups} />
      </HomeContainer>
      {show.facts && <AboutFacts content={content.facts} site={site} />}
      {show.bento && <AboutBento content={content} githubStats={githubStats} />}
      {show.services && <ServiceSection content={content} home={home} serviceGroups={serviceGroups} />}
      {show.skills && <SkillSection content={content} categories={skillGroups} />}
      {show.experience && <ExperienceSection content={content} entries={experience} />}
      {show.github && github && <GitHubSection data={github} content={content.github} />}
      {show.packages && packages && <PackagesSection data={packages} content={content.packages} />}
      {show.feedback && <FeedbackSection items={feedback} content={feedbackText} />}
      <FinalCta content={home.finalCta} channels={home.channels} />
    </div>
  );
};

export default AboutPageView;

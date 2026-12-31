import React from "react";
import type { PageContent } from "@/lib/cms/registry";
import type { Project } from "@/types/project";
import type { ExperienceEntry } from "@/types/experience";
import type { ServiceCategory } from "@/types/service";
import type { SkillCategory } from "@/types/skills";
import type { PublicFeedback } from "@/lib/data/feedback";
import HomeHero from "@/components/home/HomeHero";
import TeamsMarquee from "@/components/home/TeamsMarquee";
import ProofStrip from "@/components/home/ProofStrip";
import FeaturedWorksSection from "@/components/home/FeaturedWorksSection";
import FeedbackSection, { type FeedbackText } from "@/components/home/FeedbackSection";
import WhySection from "@/components/home/WhySection";
import ServiceOverviewSection from "@/components/home/ServiceOverviewSection";
import ProcessSection from "@/components/home/ProcessSection";
import ToolboxSection from "@/components/home/ToolboxSection";
import FAQSection from "@/components/home/FAQSection";
import FinalCta from "@/components/home/FinalCta";
import FaqJsonLd from "@/components/seo/FaqJsonLd";

interface HomePageViewProps {
  content: PageContent<"home">;
  projects: Project[];
  experience: ExperienceEntry[];
  serviceGroups: ServiceCategory[] | null;
  skillGroups: SkillCategory[] | null;
  feedback: PublicFeedback[];
  feedbackText: FeedbackText;
  /** What About shows: two sections here link to its full lists. */
  about: PageContent<"about">["visibility"];
}

// Story order: who (hero) -> proof (teams, numbers, work) -> what (services) -> why me
// -> how (process, tools) -> other people's word (feedback) -> objections (FAQ) ->
// action (contact). Work is followed by what can be built, the question it raises;
// feedback sits late, as the last reassurance before the ask.
export default function HomePageView({ content, projects, experience, serviceGroups, skillGroups, feedback, feedbackText, about }: HomePageViewProps) {
  const { visibility: show } = content;
  return (
    <div>
      <HomeHero content={content.hero} show={show} proof={<ProofStrip content={content.proof} projects={projects} skillGroups={skillGroups} />} />
      {show.teams && <TeamsMarquee content={content.teams} experience={experience} />}
      {show.works && <FeaturedWorksSection content={content.home} projects={projects} />}
      {show.services && <ServiceOverviewSection linkToAll={about.services} content={content.home} serviceGroups={serviceGroups} />}
      {show.why && <WhySection content={content.why} />}
      {show.process && <ProcessSection content={content.process} labels={content.home} />}
      {show.toolbox && <ToolboxSection linkToAll={about.skills} content={content.home} skillGroups={skillGroups} />}
      {show.feedback && <FeedbackSection items={feedback} content={feedbackText} />}
      {show.faq && <FAQSection content={content.faq} labels={content.home} />}
      <FinalCta content={content.finalCta} channels={content.channels} />
      {show.faq && <FaqJsonLd content={content.faq} />}
    </div>
  );
}

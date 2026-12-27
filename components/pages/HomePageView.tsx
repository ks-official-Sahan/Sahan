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
import FeedbackSection from "@/components/home/FeedbackSection";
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
}

// Story order: who (hero) -> proof (teams, numbers, work) -> what (services) -> why me
// -> how (process, tools) -> other people's word (feedback) -> objections (FAQ) ->
// action (contact). Work is followed by what can be built, the question it raises;
// feedback sits late, as the last reassurance before the ask.
export default function HomePageView({ content, projects, experience, serviceGroups, skillGroups, feedback }: HomePageViewProps) {
  return (
    <div>
      <HomeHero content={content.hero} proof={<ProofStrip content={content.proof} projects={projects} skillGroups={skillGroups} />} />
      <TeamsMarquee content={content.teams} experience={experience} />
      <FeaturedWorksSection content={content.home} projects={projects} />
      <ServiceOverviewSection content={content.home} serviceGroups={serviceGroups} />
      <WhySection content={content.why} />
      <ProcessSection content={content.process} labels={content.home} />
      <ToolboxSection content={content.home} skillGroups={skillGroups} />
      <FeedbackSection items={feedback} />
      <FAQSection content={content.faq} labels={content.home} />
      <FinalCta content={content.finalCta} channels={content.channels} />
      <FaqJsonLd content={content.faq} />
    </div>
  );
}

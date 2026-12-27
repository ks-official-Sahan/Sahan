import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SnapRow from "@/components/home/SnapRow";
import ProjectCard from "@/components/works/ProjectCard";
import type { PageContent } from "@/lib/cms/registry";
import { withPreviews } from "@/lib/works/previews";
import type { Project } from "@/types/project";
import Link from "next/link";
import React from "react";

interface FeaturedWorksSectionProps {
  content: PageContent<"home">["home"];
  projects: Project[];
}

const FeaturedWorksSection = ({ content: home, projects }: FeaturedWorksSectionProps) => {
  const featuredProjects = projects.filter((project) => project.featured);

  if (featuredProjects.length === 0) return null;

  return (
    <HomeSection id="works" labelledBy="works-title">
      <SectionHeading
        id="works-title"
        title={home.works.title}
        description={home.works.subtitle}
        action={
          <Link
            href="/works"
            className="btn btn-quiet btn-sm arrow-nudge"
          >
            {home.works.buttonTitle}
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />

      <div className="mt-10">
        <SnapRow
          label="Featured projects"
          gridClassName="s768:grid-cols-2 s768:gap-5 lg:grid-cols-[1.35fr_1fr]"
        >
          {featuredProjects.map((project) => (
            <ProjectCard key={project.slug} project={withPreviews(project)} />
          ))}
        </SnapRow>
      </div>
    </HomeSection>
  );
};

export default FeaturedWorksSection;

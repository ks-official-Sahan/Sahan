import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SnapRow from "@/components/home/SnapRow";
import SectionEmpty from "@/components/site/SectionEmpty";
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
  const featured = projects.filter((project) => project.featured);
  // Published work is never hidden because nobody marked any of it as Featured.
  const shown = featured.length > 0 ? featured : projects.slice(0, 4);

  return (
    <HomeSection id="works" labelledBy="works-title">
      <SectionHeading
        id="works-title"
        title={home.works.title}
        description={home.works.subtitle}
        action={
          shown.length > 0 && (
            <Link
              href="/works"
              className="btn btn-quiet btn-sm arrow-nudge"
            >
              {home.works.buttonTitle}
              <Icon name="arrow-up-right" className="size-4" />
            </Link>
          )
        }
      />

      {shown.length > 0 ? (
        <div className="mt-10">
          <SnapRow
            label="Featured projects"
            gridClassName="s768:grid-cols-2 s768:gap-5 lg:grid-cols-[1.35fr_1fr]"
          >
            {shown.map((project) => (
              <ProjectCard key={project.slug} project={withPreviews(project)} />
            ))}
          </SnapRow>
        </div>
      ) : (
        <SectionEmpty
          icon={{ name: "layers" }}
          title="No projects published yet."
          text="Case studies will appear here. Until then, tell me what you want to build."
          action={
            <Link href="/contact" className="btn btn-primary btn-sm">
              Contact me
            </Link>
          }
        />
      )}
    </HomeSection>
  );
};

export default FeaturedWorksSection;

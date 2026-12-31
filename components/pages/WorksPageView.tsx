"use client";

import CountUp from "@/components/home/CountUp";
import FeedbackSection, { type FeedbackText } from "@/components/home/FeedbackSection";
import { HomeContainer, stagger } from "@/components/home/HomeSection";
import WorksBehind from "@/components/works/WorksBehind";
import WorksExplorer from "@/components/works/WorksExplorer";
import type { PageContent } from "@/lib/cms/registry";
import type { PublicFeedback } from "@/lib/data/feedback";
import { teamOf } from "@/lib/works/links";
import type { Project } from "@/types/project";
import type { SkillCategory } from "@/types/skills";
import React, { ReactNode } from "react";

interface WorksPageViewProps {
  content: PageContent<"works">;
  projects: Project[];
  finalCta: ReactNode;
  skillGroups: SkillCategory[] | null;
  /** Featured Feedback; empty shows the invitation to write some. */
  feedback: PublicFeedback[];
  feedbackText: FeedbackText;
}

export default function WorksPageView({ content, projects, finalCta, skillGroups, feedback, feedbackText }: WorksPageViewProps) {
  const { hero, stats: labels, visibility: show } = content;
  const stats = [
    { value: projects.length, key: "projects", label: labels.projects },
    { value: projects.filter((project) => project.status === "live").length, key: "live", label: labels.live },
    { value: new Set(projects.map(teamOf)).size, key: "teams", label: labels.teams },
  ].filter((stat) => stat.value > 0);

  return (
    <div className="w-full overflow-clip font-medium">
      <section aria-labelledby="works-title" className="w-full">
        <>
          <div className="flex pb-[clamp(2.5rem,5vw,4rem)] pt-[clamp(6.5rem,12vw,9rem)]">
            <HomeContainer>
              <div className="flex flex-col items-start gap-6">
                <p
                  style={stagger(0)}
                  className="hero-rise inline-flex items-center gap-3 rounded-full border border-bBORDERFADE bg-bCHIP py-2 pl-3 pr-4 text-sm font-medium"
                >
                  <span
                    aria-hidden="true"
                    className="status-ping relative h-2.5 w-2.5 rounded-full bg-bICON text-bICON"
                  />
                  {hero.status}
                </p>

                <h1
                  id="works-title"
                  style={stagger(1)}
                  className="hero-rise max-w-[18ch] text-balance text-[length:clamp(2.25rem,1.1rem+4.6vw,5rem)] font-semibold leading-[1.04] tracking-[-0.03em]"
                >
                  {hero.title}
                </h1>

                <p
                  style={stagger(2)}
                  className="hero-rise max-w-[52ch] text-[length:clamp(1.05rem,0.9rem+0.5vw,1.3rem)] leading-relaxed opacity-70"
                >
                  {hero.description}
                </p>

                {show.stats && stats.length > 0 && <dl
                  style={stagger(3)}
                  className="hero-rise mt-2 flex flex-wrap gap-x-10 gap-y-4"
                >
                  {stats.map((stat) => (
                    <div key={stat.key} className="flex flex-col gap-1">
                      <dt className="order-2 text-sm opacity-70">
                        {stat.label}
                      </dt>
                      <dd className="order-1 text-[length:clamp(2rem,1.4rem+2vw,3rem)] font-semibold leading-none tabular-nums">
                        <CountUp to={stat.value} />
                      </dd>
                    </div>
                  ))}
                </dl>}
              </div>
            </HomeContainer>
          </div>
        </>
      </section>

      <WorksExplorer content={content} projects={projects} />
      {show.behind && <WorksBehind content={content} skillGroups={skillGroups} />}
      {show.feedback && <FeedbackSection items={feedback} content={feedbackText} />}
      {finalCta}
    </div>
  );
}

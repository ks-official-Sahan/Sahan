import CountUp from "@/components/home/CountUp";
import type { PageContent } from "@/lib/cms/registry";
import type { Project } from "@/types/project";
import type { SkillCategory } from "@/types/skills";
import { MySkills } from "@/contents/skills";
import React from "react";

interface ProofStripProps {
  content: PageContent<"home">["proof"];
  projects: Project[];
  /** Published skills; null when storage is unavailable, and the code defaults stand in. */
  skillGroups: SkillCategory[] | null;
}

const ProofStrip = ({ content, projects, skillGroups }: ProofStripProps) => {
  // Every number is derived from this site's own data, so the strip can never
  // claim more than the Works and Skills pages already show.
  const platformCount = new Set(projects.flatMap((p) => p.platforms ?? [])).size;
  const clientSites = projects.filter((p) => p.category === "freelance").length;
  // Tools only: working-style skills and repeats across categories don't count.
  const skillCount = new Set(
    (skillGroups ?? MySkills.tabs.categories)
      .filter(
        (category) =>
          !["General Skills", "Mentoring Skills"].includes(category.category)
      )
      .flatMap((category) => category.skills.map((skill) => skill.name))
  ).size;

  const stats = [
    { value: projects.length, label: "Projects shipped" },
    { value: clientSites, label: "Client websites" },
    { value: platformCount, label: "Platforms covered" },
    { value: skillCount, label: "Technologies used" },
  ].filter((stat) => stat.value > 0); // "0 projects" is not proof

  if (stats.length === 0) return null;

  // One ruled row of identical units, read in a single sweep.
  return (
    <dl aria-label="Track record" className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-3xl bg-bCARD p-5 s640:auto-cols-fr s640:grid-flow-col s640:grid-cols-none s640:p-6">
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col gap-1.5">
          {/* dt stays first in the DOM (required by dl); flex order puts the
              number visually above its label. */}
          <dt className="mono order-2 text-[12px] text-secondaryT">{stat.label}</dt>
          <dd className="order-1 text-[length:clamp(2rem,1.4rem+1.6vw,2.75rem)] font-[650] leading-none tracking-[-0.03em] tabular-nums">
            <CountUp to={stat.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
};

export default ProofStrip;

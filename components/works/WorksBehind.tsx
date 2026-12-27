import ChipMarquee from "@/components/common/ChipMarquee";
import SkillChip from "@/components/common/SkillChip";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import { MySkills } from "@/contents/skills";
import type { PageContent } from "@/lib/cms/registry";
import type { SkillCategory } from "@/types/skills";
import React from "react";

interface WorksBehindProps {
  content: PageContent<"works">;
  skillGroups?: SkillCategory[] | null;
}

// Two slow rows drifting in opposite directions. Both can be dragged or paused, both
// fall back to wrapped chips for reduced motion.
const WorksBehind = ({ content, skillGroups }: WorksBehindProps) => {
  const { behind } = content;
  const categories = skillGroups ?? MySkills.tabs.categories;
  const allSkills = categories.flatMap((category) => category.skills);
  const byName = new Map(allSkills.map((skill) => [skill.name, skill]));
  const stack = behind.stack
    .map((name) => byName.get(name))
    .filter((skill): skill is NonNullable<typeof skill> => Boolean(skill));

  return (
    <HomeSection id="behind" labelledBy="behind-title" band>
      <SectionHeading
        id="behind-title"
        title={behind.title}
        description={behind.subtitle}
      />

      <div className="reveal mt-10 flex flex-col gap-8">
        <ChipMarquee
          label={behind.capabilitiesLabel}
          heading={<h3 className="text-sm font-semibold opacity-70">{behind.capabilitiesLabel}</h3>}
          className="flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:[&_h3]:col-span-2"
          duration={55}
          minItems={3}
        >
          {behind.capabilities.map((item) => (
            <span
              key={item}
              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-bBORDERFADE bg-bCARD px-4 py-2 text-sm"
            >
              {item}
            </span>
          ))}
        </ChipMarquee>

        {stack.length > 0 && (
          <ChipMarquee
            label={behind.stackLabel}
            heading={<h3 className="text-sm font-semibold opacity-70">{behind.stackLabel}</h3>}
            className="flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:[&_h3]:col-span-2"
            duration={45}
            reverse
            minItems={3}
          >
            {stack.map((skill) => (
              <SkillChip key={skill.name} skill={skill} />
            ))}
          </ChipMarquee>
        )}
      </div>
    </HomeSection>
  );
};

export default WorksBehind;

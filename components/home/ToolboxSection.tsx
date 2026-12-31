import Icon from "@/components/icons/Icon";
import ChipMarquee from "@/components/common/ChipMarquee";
import SkillChip from "@/components/common/SkillChip";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SectionEmpty from "@/components/site/SectionEmpty";
import type { PageContent } from "@/lib/cms/registry";
import { MySkills } from "@/contents/skills";
import type { SkillCategory } from "@/types/skills";
import Link from "next/link";
import React from "react";

// Working-style skills live on the About page; the home toolbox is the stack.
const softCategories = ["General Skills", "Mentoring Skills"];
const stackCategories = MySkills.tabs.categories.filter(
  (category) => !softCategories.includes(category.category)
);

// Each row is a category label plus a slow marquee of its tools, alternating
// direction so the block reads as woven rather than as one long ticker. Every row
// can be dragged, stepped or paused; reduced-motion visitors get wrapped chips.

interface ToolboxSectionProps {
  /** Off when About hides the full list this links to. */
  linkToAll: boolean;
  content: PageContent<"home">["home"];
  skillGroups?: SkillCategory[] | null;
}

const ToolboxSection = ({ content: home, linkToAll, skillGroups }: ToolboxSectionProps) => {
  const categories = skillGroups ?? MySkills.tabs.categories;
  const stackCategories = categories.filter((category) => !softCategories.includes(category.category) && category.skills.length > 0);

  return (
    <HomeSection id="toolbox" labelledBy="toolbox-title">
      <SectionHeading
        id="toolbox-title"
        title={home.toolbox.title}
        description={home.toolbox.subtitle}
        action={
          linkToAll && stackCategories.length > 0 && (
            <Link
              href="/about#skills"
              className="btn btn-quiet btn-sm arrow-nudge"
            >
              All skills
              <Icon name="arrow-up-right" className="size-4" />
            </Link>
          )
        }
      />

      {stackCategories.length > 0 ? (
        <div className="reveal mt-10 divide-y divide-bBORDERFADE overflow-hidden rounded-[16px] border border-bBORDERFADE bg-bCARD">
          {stackCategories.map((category, index) => (
            <ChipMarquee
              key={category.id}
              label={`${category.category} skills`}
              heading={<h3 className="text-sm font-semibold opacity-80">{category.category}</h3>}
              reverse={index % 2 === 1}
              // Per chip, so a short row drifts at the same pace as a long one.
              duration={category.skills.length * 3.2}
              minItems={3}
              className="grid grid-cols-1 items-center gap-3 px-5 py-4 lg:grid-cols-[180px_minmax(0,1fr)_auto] lg:gap-8 lg:px-8 lg:py-5"
            >
              {category.skills.map((skill) => (
                <SkillChip key={skill.name} skill={skill} />
              ))}
            </ChipMarquee>
          ))}
        </div>
      ) : (
        <SectionEmpty
          icon={{ name: "code-xml" }}
          title="No tools listed yet."
          text="Ask me which stack would suit your project."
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

export default ToolboxSection;

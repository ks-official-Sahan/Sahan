import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SectionEmpty from "@/components/site/SectionEmpty";
import type { PageContent } from "@/lib/cms/registry";
import type { ExperienceEntry } from "@/types/experience";
import Link from "next/link";
import React from "react";

interface ExperienceSectionProps {
  content: PageContent<"about">;
  entries: ExperienceEntry[];
}

const chip =
  "rounded-full border border-bBORDERFADE bg-bCHIP px-2.5 py-0.5 text-xs";

// One card per role: period on the left, the work on the right. Read top to
// bottom it is the career; nothing here is scroll-jacked or animated by JS.
const ExperienceSection = ({ content, entries }: ExperienceSectionProps) => {
  const typeLabels: Record<string, string> = {
    "full-time": content.experience.typeLabelFulltime,
    contract: content.experience.typeLabelContract,
    "part-time": content.experience.typeLabelParttime,
    internship: content.experience.typeLabelInternship,
    freelance: content.experience.typeLabelFreelance,
  };

  return (
  <HomeSection id="experience" labelledBy="experience-title">
    <SectionHeading
      id="experience-title"
      title={content.experience.title}
      description={content.experience.description}
    />

    {entries.length > 0 ? (
    <ol className="mt-10 flex flex-col gap-3">
      {entries.map((entry) => (
        <li
          key={`${entry.company}-${entry.period}`}
          className="reveal surface grid grid-cols-1 gap-3 rounded-2xl bg-bCARD p-6 lg:grid-cols-[200px_1fr] lg:gap-10 lg:p-8"
        >
          <div className="text-sm font-semibold tabular-nums opacity-70 lg:text-base">
            {entry.period}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="text-lg font-semibold">{entry.role}</h3>
              {entry.companyUrl ? (
                <Link
                  href={entry.companyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-bICON underline-offset-4 hover:underline"
                >
                  {entry.company}
                  <Icon name="external-link" className="size-[13px]" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </Link>
              ) : (
                <span className="font-semibold opacity-80">{entry.company}</span>
              )}
              <span className={chip}>
                {typeLabels[entry.type] ?? entry.type}
              </span>
              {entry.current && (
                <span className="rounded-full bg-bCHIPSELECTED px-2.5 py-0.5 text-xs font-semibold text-[#16171a]">
                  {content.experience.currentBadge}
                </span>
              )}
            </div>

            {entry.location && (
              <div className="text-sm opacity-70">{entry.location}</div>
            )}

            {entry.highlights.length > 0 && (
              <ul className="max-w-[70ch] list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed opacity-80">
                {entry.highlights.map((highlight, index) => (
                  <li key={index}>{highlight}</li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ol>
    ) : (
      <SectionEmpty
        icon={{ name: "file-description" }}
        title="No roles listed yet."
        text="My work history is also on LinkedIn."
        action={
          <a href="https://www.linkedin.com/in/sahan-sachintha" target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
            Open LinkedIn
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        }
      />
    )}
  </HomeSection>
);
};

export default ExperienceSection;

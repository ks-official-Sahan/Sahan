import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import { Identity } from "@/config/site";
import type { PageContent } from "@/lib/cms/registry";
import React from "react";

interface AboutFactsProps {
  content: PageContent<"about">["facts"];
  site: PageContent<"site">;
}

// The direct answer to "who is Sahan Sachintha", in page text: several people
// share the name, so search engines and AI assistants need the facts that tell
// this one apart. Same source as the Person JSON-LD (the CMS, Site-wide).
const AboutFacts = ({ content, site: { identity, profiles } }: AboutFactsProps) => {
  const facts: ReadonlyArray<readonly [string, string]> = [
    [content.fullNameLabel, `${Identity.fullLegalName}, also spelled ${Identity.fullNameVariant}`],
    [content.knownAsLabel, profiles.knownAs.join(", ")],
    [content.basedInLabel, identity.locationLine],
    [content.worksAtLabel, `${identity.org}, remotely`],
    [content.educationLabel, `${identity.education.degree}, ${identity.education.school}`],
  ];
  const accounts = profiles.accounts.filter((account) => account.about);

  return (
    <HomeSection id="who" labelledBy="who-title">
      <SectionHeading id="who-title" title={content.title} />
      <p className="mt-6 max-w-[65ch] whitespace-pre-line text-lg leading-relaxed opacity-80">{content.intro}</p>
      <dl className="mt-8 grid gap-x-10 gap-y-6 s640:grid-cols-2 lg:grid-cols-3">
        {facts.map(([term, value], index) => (
          <div key={index} className="border-t border-bBORDERFADE pt-4">
            <dt className="text-sm opacity-70">{term}</dt>
            <dd className="mt-1 text-base">{value}</dd>
          </div>
        ))}
        {accounts.length > 0 && <div className="border-t border-bBORDERFADE pt-4">
          <dt className="text-sm opacity-70">{content.profilesLabel}</dt>
          <dd className="mt-1 flex flex-wrap gap-x-4 text-base">
            {accounts.map(({ label, href }) => (
              <a key={href} href={href} target="_blank" rel="me noopener noreferrer" className="inline-flex min-h-8 min-w-6 items-center underline underline-offset-4">
                {label}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ))}
          </dd>
        </div>}
      </dl>
    </HomeSection>
  );
};

export default AboutFacts;

import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import { Identity, Site, SiteMetadata } from "@/config/site";
import React from "react";

// The direct answer to "who is Sahan Sachintha", in page text: several people
// share the name, so search engines and AI assistants need the facts that tell
// this one apart. Same source as the Person JSON-LD (config/site.ts).
const FACTS: ReadonlyArray<readonly [string, string]> = [
  ["Full name", `${Identity.fullLegalName}, also spelled ${Identity.fullNameVariant}`],
  ["Also known as", Identity.knownAs.join(", ")],
  ["Based in", Identity.locationLine],
  ["Works at", `${Site.org}, remotely`],
  ["Education", `${Identity.education.degree}, ${Identity.education.name} (via ${Identity.education.via})`],
];

const PROFILES: ReadonlyArray<readonly [string, string]> = [
  ["GitHub", Site.gitHubUrl],
  ["LinkedIn", "https://www.linkedin.com/in/sahan-sachintha"],
  ["npm", "https://www.npmjs.com/org/sahan-sac"],
  ["X", "https://x.com/SahanSubasingha"],
  ["YouTube", "https://www.youtube.com/@Sahan.Motion"],
];

const AboutFacts = () => (
  <HomeSection id="who" labelledBy="who-title">
    <SectionHeading id="who-title" title={`Who is ${SiteMetadata.legalName}?`} />
    <p className="mt-6 max-w-[65ch] text-lg leading-relaxed opacity-80">
      {SiteMetadata.legalName} is a full-stack software engineer from {Identity.locality}, Sri Lanka. He works remotely at {Site.org} and
      builds websites, web apps and mobile apps for clients in Sri Lanka and the UAE.
      Other people share this name: this one is {SiteMetadata.githubUsername} on GitHub and @sahan-sac on npm.
    </p>
    <dl className="mt-8 grid gap-x-10 gap-y-6 s640:grid-cols-2 lg:grid-cols-3">
      {FACTS.map(([term, value]) => (
        <div key={term} className="border-t border-bBORDERFADE pt-4">
          <dt className="text-sm opacity-70">{term}</dt>
          <dd className="mt-1 text-base">{value}</dd>
        </div>
      ))}
      <div className="border-t border-bBORDERFADE pt-4">
        <dt className="text-sm opacity-70">Profiles</dt>
        <dd className="mt-1 flex flex-wrap gap-x-4 text-base">
          {PROFILES.map(([label, href]) => (
            <a key={href} href={href} target="_blank" rel="me noopener noreferrer" className="inline-flex min-h-8 min-w-6 items-center underline underline-offset-4">
              {label}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ))}
        </dd>
      </div>
    </dl>
  </HomeSection>
);

export default AboutFacts;

import { HomeContainer } from "@/components/home/HomeSection";
import Marquee from "@/components/ui/marquee";
import type { PageContent } from "@/lib/cms/registry";
import type { ExperienceEntry } from "@/types/experience";
import type { Project } from "@/types/project";
import React from "react";

const fade =
  "[mask-image:linear-gradient(to_right,transparent,#000_10%,#000_90%,transparent)]";

interface TeamsMarqueeProps {
  content: PageContent<"home">["teams"];
  experience: ExperienceEntry[];
}

const TeamsMarquee = ({ content: teams, experience }: TeamsMarqueeProps) => {
  // Real names only: every employer from the experience list plus every project
  // title. Text, not logos, so nothing here implies a brand endorsement.
  const names = [
    ...new Set([
      ...experience.filter((entry) => entry.type !== "freelance").map((entry) =>
        entry.company.replace(/\s+(PVT\s+)?Ltd$/i, "")
      ),
    ]),
  ];

  if (names.length === 0) return null;

  return (
    <section aria-label={teams.label} className="w-full pt-2">
      <HomeContainer>
        <p className="mb-3 text-sm opacity-70">{teams.label}</p>

        {/* Screen readers get a plain list; the moving copy is decoration. */}
        <ul className="sr-only motion-reduce:not-sr-only motion-reduce:flex motion-reduce:flex-wrap motion-reduce:gap-x-8 motion-reduce:gap-y-2">
          {names.map((name) => (
            <li key={name} className="min-w-0 [overflow-wrap:anywhere] text-lg font-semibold opacity-70">
              {name}
            </li>
          ))}
        </ul>

        {/* aria-hidden on Marquee covers the copies but not its pause toggle. */}
        <div className="motion-reduce:hidden">
          <Marquee aria-hidden="true" fadeClassName={fade} pauseOnHover className="p-0 [--duration:50s] [--gap:3rem]">
            {names.map((name) => (
              <span
                key={name}
                className="whitespace-nowrap text-xl font-semibold opacity-75 transition-opacity duration-200 hover:opacity-100"
              >
                {name}
              </span>
            ))}
          </Marquee>
        </div>
      </HomeContainer>
    </section>
  );
};

export default TeamsMarquee;

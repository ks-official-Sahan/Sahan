import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import type { PageContent } from "@/lib/cms/registry";
import { Site, SiteMetadata } from "@/config/site";
import Photo from "@/components/site/Photo";
import { previewOf } from "@/lib/works/previews";
import React from "react";

const icons = {
  layers: { name: "layers" },
  smartphone: { lucideIconName: "Smartphone" },
  shield: { name: "shield-check" },
  globe: { name: "globe" },
} as const;

// Benefits before features, and a list rather than a card grid: the heading
// stays pinned on wide screens while the four reasons scroll past it.

interface WhySectionProps {
  content: PageContent<"home">["why"];
}

const WhySection = ({ content: why }: WhySectionProps) => {

  return (
    <HomeSection id="why" labelledBy="why-title">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHeading
            id="why-title"
            title={why.title}
            description={why.subtitle}
          />
          {/* The person behind the promise. The sheet stays light in both themes so the dark suit reads. */}
          <figure className="reveal portrait-ground relative mt-8 aspect-[5/4] w-full overflow-hidden rounded-3xl s640:aspect-[16/10] lg:aspect-[4/5] lg:max-w-[22rem]">
            <Photo
              src="/me/sahan-full.webp"
              preview={previewOf("/me/sahan-full.webp")}
              alt={`Portrait of ${Site.authorFullName}`}
              fill
              sizes="(min-width: 1024px) 22rem, 100vw"
              className="object-cover [object-position:50%_14%] s640:object-contain s640:object-bottom lg:object-cover lg:[object-position:50%_10%]"
            />
            <figcaption className="mono absolute bottom-3 left-3 rounded-full bg-[#16171a] px-3 py-1.5 text-[11px] text-[#e7e7e3]">
              {SiteMetadata.legalName}
            </figcaption>
          </figure>
        </div>

        <ul className="h-fit divide-y divide-foreground/[0.08] rounded-3xl bg-bCARD px-5 s768:px-8">
          {why.points.map((point) => {
            // An unknown CMS value falls back to a neutral icon, never an empty one.
            const icon = icons[point.icon as keyof typeof icons] ?? icons.layers;

            return (
              <li
                key={point.title}
                className="reveal flex gap-5 py-7 s768:gap-6 s768:py-8"
              >
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-bCHIP text-foreground"
                >
                  <Icon {...icon} size={20} />
                </span>
                <div>
                  <h3 className="text-lg font-semibold leading-snug s768:text-xl">
                    {point.title}
                  </h3>
                  <p className="mt-2 max-w-[52ch] text-[15px] leading-relaxed text-secondaryT s768:text-base">
                    {point.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </HomeSection>
  );
};

export default WhySection;

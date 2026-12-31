import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SectionEmpty from "@/components/site/SectionEmpty";
import type { PageContent } from "@/lib/cms/registry";
import { MyServices } from "@/contents/service";
import type { ServiceCategory } from "@/types/service";
import Link from "next/link";
import React from "react";

interface ServiceOverviewSectionProps {
  /** Off when About hides the full list this links to. */
  linkToAll: boolean;
  content: PageContent<"home">["home"];
  serviceGroups?: ServiceCategory[] | null;
}

const ServiceOverviewSection = ({ content: home, linkToAll, serviceGroups }: ServiceOverviewSectionProps) => {
  const categories = serviceGroups ?? MyServices.categories;
  const featuredServices = categories.find((category) => category.services.length > 0)?.services.slice(0, 3) ?? [];

  return (
    <HomeSection id="services" labelledBy="services-title">
      <SectionHeading
        id="services-title"
        title={home.services.title}
        description={home.services.subtitle}
        action={
          linkToAll && featuredServices.length > 0 && (
            <Link
              href="/about#services"
              className="btn btn-quiet btn-sm arrow-nudge"
            >
              View all services
              <Icon name="arrow-up-right" className="size-4" />
            </Link>
          )
        }
      />

      {featuredServices.length > 0 ? (
        <ul className="mt-10 divide-y divide-foreground/[0.08] rounded-3xl bg-bCARD px-5 s768:px-8">
          {featuredServices.map((item) => (
            <li
              key={item.id}
              className="reveal grid grid-cols-1 gap-x-10 gap-y-3 py-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-baseline lg:py-9"
            >
              <h3 className="text-[length:clamp(1.5rem,1.1rem+1.6vw,2.25rem)] font-[650] leading-[1.1] tracking-[-0.03em]">
                {item.name}
              </h3>
              <div>
                <p className="max-w-[56ch] text-base leading-relaxed text-secondaryT">{item.description}</p>
                {item.done && item.done.list.length > 0 && (
                  <p className="mono mt-4 tabular-nums">
                    {item.done.list.map((done) => `${done.count} ${done.name.toLowerCase()}`).join("  /  ")}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <SectionEmpty
          icon={{ name: "code" }}
          title="No services listed yet."
          text="Tell me what you need, and I will say whether I can help."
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

export default ServiceOverviewSection;

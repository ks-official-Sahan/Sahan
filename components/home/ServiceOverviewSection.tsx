import Icon from "@/components/icons/Icon";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import type { PageContent } from "@/lib/cms/registry";
import { MyServices } from "@/contents/service";
import type { ServiceCategory } from "@/types/service";
import Link from "next/link";
import React from "react";

interface ServiceOverviewSectionProps {
  content: PageContent<"home">["home"];
  serviceGroups?: ServiceCategory[] | null;
}

const ServiceOverviewSection = ({ content: home, serviceGroups }: ServiceOverviewSectionProps) => {
  const categories = serviceGroups ?? MyServices.categories;
  const featuredServices = categories[0]?.services.slice(0, 3) ?? [];

  return (
    <HomeSection id="services" labelledBy="services-title">
      <SectionHeading
        id="services-title"
        title={home.services.title}
        description={home.services.subtitle}
        action={
          <Link
            href="/about#services"
            className="btn btn-quiet btn-sm arrow-nudge"
          >
            View all services
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />

      <ol className="mt-12 border-t border-foreground/10">
        {featuredServices.map((item, index) => (
          <li
            key={item.id}
            className="reveal grid grid-cols-1 gap-x-10 gap-y-3 border-b border-foreground/10 py-8 lg:grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.3fr)] lg:items-baseline lg:py-10"
          >
            <span aria-hidden="true" className="mono text-secondaryT">
              {String(index + 1).padStart(2, "0")}
            </span>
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
      </ol>
    </HomeSection>
  );
};

export default ServiceOverviewSection;

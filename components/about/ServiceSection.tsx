import ServiceBox from "@/components/about/ServiceBox";
import ServiceGlyph from "@/components/about/ServiceGlyph";
import ChipMarquee from "@/components/common/ChipMarquee";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SectionEmpty from "@/components/site/SectionEmpty";
import { MyServices } from "@/contents/service";
import type { ServiceCategory } from "@/types/service";
import type { PageContent } from "@/lib/cms/registry";
import Link from "next/link";
import React from "react";

interface ServiceSectionProps {
  content: PageContent<"about">;
  home: PageContent<"home">;
  serviceGroups?: ServiceCategory[] | null;
}

const ServiceSection = ({ content, home, serviceGroups }: ServiceSectionProps) => {
  const categories = (serviceGroups ?? MyServices.categories).filter((category) => category.services.length > 0);
  const allServices = categories.flatMap((category) => category.services);
  return (
    <HomeSection id="services" labelledBy="services-title">
      <SectionHeading
        id="services-title"
        title={content.services.title}
        description={content.services.subtitle}
      />

      {categories.length > 0 ? (
        <>
          {/* Everything on offer, drifting past; stops on hover. */}
          <ChipMarquee
            label={content.services.marqueeLabel}
            duration={60}
            className="mt-8"
            minItems={6}
          >
            {allServices.map((item) => (
              <span
                key={item.id}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-bBORDERFADE bg-bCHIP py-1.5 pl-2.5 pr-4 text-sm"
              >
                <ServiceGlyph service={item} size={16} className="text-bICON" />
                {item.name}
              </span>
            ))}
          </ChipMarquee>

          <div className="mt-10">
            <ServiceBox content={content} categories={categories} />
          </div>
        </>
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

export default ServiceSection;

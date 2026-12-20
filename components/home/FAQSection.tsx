"use client";

import Descriptor from "@/components/home/Descriptor";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import type { PageContent } from "@/lib/cms/registry";
import Link from "next/link";
import React, { useState } from "react";

interface FAQSectionProps {
  content: PageContent<"home">["faq"];
  labels: PageContent<"home">["home"];
}

const FAQSection = ({ content: faq, labels: home }: FAQSectionProps) => {
  const { questions } = faq;
  const [openId, setOpenId] = useState<number | null>(null); // index or null

  return (
    <HomeSection id="faq" labelledBy="faq-title">
      <SectionHeading
        id="faq-title"
        title={home.faq.title}
        description={home.faq.subtitle}
      />

      <div className="mt-10 flex w-full flex-col gap-10 lg:flex-row lg:gap-16">
        <div className="flex h-fit flex-col rounded-3xl bg-bCARD px-5 s768:px-8 lg:w-7/12">
          {questions.map((item, index) => (
            <Descriptor
              key={index}
              item={item}
              index={index}
              isOpen={openId === index}
              onToggle={() => setOpenId(openId === index ? null : index)}
            />
          ))}
        </div>

        <aside className="flex h-fit flex-1 flex-col gap-3 rounded-[24px] bg-bCARD p-6 lg:sticky lg:top-28">
          <h3 className="text-lg font-semibold">Still have questions?</h3>
          <p className="text-[15px] leading-relaxed opacity-70">
            Send me a message and we can talk it through.
          </p>
          <Link
            href="/contact"
            className="btn btn-quiet btn-sm mt-2 w-fit"
          >
            Contact me
          </Link>
        </aside>
      </div>
    </HomeSection>
  );
};

export default FAQSection;

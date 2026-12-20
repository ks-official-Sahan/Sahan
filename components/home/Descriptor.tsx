"use client";

import Icon from "@/components/icons/Icon";
import type { FAQItem } from "@/types/faq";
import React from "react";

interface DescriptorProps {
  item: FAQItem;
  isOpen: boolean;
  onToggle: () => void;
  index: number;
}

const Descriptor = ({ item, isOpen, onToggle, index }: DescriptorProps) => {
  const { question, answer } = item;
  // Ids stay 1-based, as they were when each question carried its own number.
  const position = index + 1;

  return (
    <div className="w-full border-b border-foreground/[0.08] last:border-b-0">
      <h3>
        <button
          type="button"
          id={`faq-trigger-${position}`}
          aria-expanded={isOpen}
          aria-controls={`faq-panel-${position}`}
          onClick={onToggle}
          className="flex min-h-16 w-full items-center justify-between gap-4 py-5 text-left"
        >
          <span className="flex items-center">
            <span className="text-[17px] font-semibold leading-snug tracking-[-0.01em] s768:text-lg">{question}</span>
          </span>

          <span
            aria-hidden="true"
            className="faq-icon flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-bCHIP"
          >
            <Icon lucideIconName="Plus" className="size-5" />
          </span>
        </button>
      </h3>

      {/* Grid rows 0fr -> 1fr grows the panel and pushes siblings down
          (accordion: grow, make room). `inert` keeps the closed answer out of
          the tab order and the accessibility tree while it stays measurable. */}
      <div
        id={`faq-panel-${position}`}
        role="region"
        aria-labelledby={`faq-trigger-${position}`}
        inert={!isOpen}
        data-open={isOpen}
        className="faq-panel grid"
      >
        <div className="min-h-0 overflow-hidden">
        <div className="flex max-w-[62ch] flex-col gap-3 pb-6 text-[15px] leading-relaxed text-secondaryT">
          <p>{answer.intro}</p>

          {answer.points && answer.points.length > 0 && (
            <ul className="list-disc space-y-1.5 pl-5 marker:text-bICON">
              {answer.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}

          {answer.outro && <p>{answer.outro}</p>}
        </div>
        </div>
      </div>
    </div>
  );
};

export default Descriptor;

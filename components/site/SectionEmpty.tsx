import Icon, { type ItshoverIconName, type LucideIconName } from "@/components/icons/Icon";
import React from "react";

interface SectionEmptyProps {
  icon: { name: ItshoverIconName } | { lucideIconName: LucideIconName };
  /** What is missing, in one line. */
  title: string;
  /** What the visitor can do instead. */
  text: string;
  /** A link or button to that next step. */
  action: React.ReactNode;
  className?: string;
}

/** A public section with nothing published: says so and offers a next step, so no heading stands over a blank box. */
export default function SectionEmpty({ icon, title, text, action, className = "mt-10" }: SectionEmptyProps) {
  return (
    <div
      data-empty=""
      className={`${className} flex flex-col items-start gap-5 rounded-[24px] border border-dashed border-bBORDERFADE bg-bCARD/40 p-[clamp(1.5rem,4vw,2.75rem)] s768:flex-row s768:items-center s768:gap-6`}
    >
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bICON_FADE text-bICON">
        <Icon {...icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-lg font-semibold leading-snug">{title}</p>
        <p className="mt-1.5 max-w-[56ch] leading-relaxed text-secondaryT">{text}</p>
      </div>
      {action}
    </div>
  );
}

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import SettingsNav from "./SettingsNav";

export interface SettingsSection {
  id: string;
  title: string;
  /** The short name in the section list. */
  nav: string;
  description: string;
  content: ReactNode;
}

/** A long settings page: the section list (a chip row on small screens, a sticky column from 1024px) beside its sections. One section needs no list. */
export default function SettingsLayout({ sections, className }: { sections: SettingsSection[]; className?: string }) {
  return (
    <div className={sections.length > 1 ? "lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10" : undefined}>
      <SettingsNav items={sections.map(({ id, nav }) => ({ id, label: nav }))} />
      <div className={cn("min-w-0 max-w-4xl space-y-8", className)}>
        {sections.map(({ id, title, description, content }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-t border-border pt-8 first:border-t-0 first:pt-0">
            <h2 id={`${id}-title`} className="text-base font-semibold">
              {title}
            </h2>
            <p className="mb-6 mt-1 max-w-[70ch] text-sm text-muted-foreground">{description}</p>
            {content}
          </section>
        ))}
      </div>
    </div>
  );
}

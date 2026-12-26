import type { ReactNode } from "react";

import { cardClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";

import SettingsNav from "./SettingsNav";

export interface SettingsSection {
  id: string;
  title: string;
  /** The short name in the section list. */
  nav: string;
  /** Sections next to each other with the same group sit under one label in the section list. */
  group?: string;
  description: string;
  content: ReactNode;
}

/**
 * A long settings page: the section list (a chip row on small screens, a sticky
 * column from 1024px) beside one card per section. From 1536px a card puts its
 * heading beside its controls. One section needs no list.
 */
export default function SettingsLayout({ sections }: { sections: SettingsSection[] }) {
  return (
    <div className={sections.length > 1 ? "lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10" : undefined}>
      <SettingsNav items={sections.map(({ id, nav, group }) => ({ id, label: nav, group }))} />
      <div className="min-w-0 max-w-4xl space-y-5 xl:max-w-none">
        {sections.map(({ id, title, description, content }) => (
          <section
            key={id}
            id={id}
            aria-labelledby={`${id}-title`}
            className={cn(cardClass, "scroll-mt-32 p-5 s640:p-6 lg:scroll-mt-24 xl:grid xl:grid-cols-[17rem_minmax(0,1fr)] xl:gap-12")}
          >
            <div className="mb-5 xl:mb-0">
              <h2 id={`${id}-title`} className="text-base font-semibold">
                {title}
              </h2>
              <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">{description}</p>
            </div>
            <div className="min-w-0">{content}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

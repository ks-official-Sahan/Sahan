import CommandPalette from "@/components/common/CommandPalette";
import Icon from "@/components/icons/Icon";

import MobileNav from "./MobileNav";
import type { NavSectionView } from "./Nav";
import ThemeToggle from "./ThemeToggle";
import UserMenu, { type UserMenuUser } from "./UserMenu";

/** Sticky top bar: drawer button on small screens, link to the site, theme, user. */
export default function Topbar({
  sections,
  user,
}: {
  sections: NavSectionView[];
  user: UserMenuUser;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3 s768:px-6">
      <MobileNav
        sections={sections}
        footer={
          <>
            <ThemeToggle />
            <UserMenu user={user} />
          </>
        }
      />
      <div className="flex flex-1 justify-center">
        <CommandPalette
          placeholder="Go to a page or run an action…"
          groups={[
            ...sections.map((section) => ({
              heading: section.label ?? "Go to",
              items: section.items.map((item) => ({ id: item.href, label: item.label, href: item.href, icon: item.icon })),
            })),
            { heading: "Site", items: [{ id: "view-site", label: "View public site", href: "/", external: true, keywords: "open website home" }] },
          ]}
          triggerClassName="w-full max-w-xs"
        />
      </div>
      <a
        href="/"
        target="_blank"
        rel="noopener"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm s480:px-3 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="sr-only s480:not-sr-only">View site</span>
        <Icon name="external-link" className="size-3.5" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <ThemeToggle />
      <UserMenu user={user} />
    </header>
  );
}

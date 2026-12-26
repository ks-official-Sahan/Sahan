import { CommandPaletteTrigger } from "@/components/common/CommandPalette";
import Icon from "@/components/icons/Icon";

import MobileNav from "./MobileNav";
import type { NavSectionView } from "./Nav";
import ThemeToggle from "./ThemeToggle";
import TopbarTitle from "./TopbarTitle";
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
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/70 bg-background/95 px-3 s768:px-6">
      {/* Equal side columns from 1024px, so the search stays on the bar's centre
          while there is room; the right side never shrinks below its content. */}
      <div className="flex min-w-0 items-center gap-2 lg:flex-1 lg:basis-0">
        <MobileNav
          sections={sections}
          footer={
            <>
              <ThemeToggle />
              <UserMenu user={user} />
            </>
          }
        />
        <TopbarTitle />
      </div>
      <div className="flex min-w-0 flex-1 justify-center lg:w-72 lg:flex-initial">
        <CommandPaletteTrigger collapse="s640" className="s640:max-w-xs" />
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 lg:min-w-max lg:flex-1 lg:basis-0">
      <a
        href="/"
        target="_blank"
        rel="noopener"
        className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground s480:px-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="sr-only s480:not-sr-only">View site</span>
        <Icon name="external-link" className="size-4" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <ThemeToggle />
      <UserMenu user={user} />
      </div>
    </header>
  );
}

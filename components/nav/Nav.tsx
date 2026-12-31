"use client";

import Photo from "@/components/site/Photo";
import { PortraitTrigger } from "@/components/site/PortraitViewer";
import React from "react";
import ThemeSwitch from "../theme/theme-switch";
import Link from "next/link";
import Icon from "@/components/icons/Icon";
import { isCurrentPage } from "@/lib/nav";
import NavItem from "./NavItem";
import { CommandPaletteTrigger } from "@/components/common/CommandPalette";

// A floating island: brand first, the one filled action last (the two places
// the eye lands), links between them. The island is ink in both themes, so it
// carries the `dark` token scope itself and its children need no theme logic.
const NavBar = ({ title, menu, action, pathname, opened, toggle }: NavBarProps) => {
  // The portrait docks here once the hero's own portrait has scrolled under the
  // island. Pages with no hero portrait show it docked from the start (CSS).
  const [docked, setDocked] = React.useState(false);
  React.useEffect(() => {
    const hero = document.querySelector("[data-hero-portrait]");
    if (!hero) return;
    const seen = new IntersectionObserver(([entry]) => setDocked(!entry.isIntersecting), { rootMargin: "-72px 0px 0px 0px" });
    seen.observe(hero);
    return () => seen.disconnect();
  }, [pathname]);

  return (
    <nav className="dark pointer-events-auto mx-auto flex h-14 w-full max-w-[26rem] items-center gap-1 rounded-full bg-[#16171a] pl-5 [html.dark_&]:bg-[#26272b] pr-1.5 text-[#e7e7e3] shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_14px_30px_-14px_rgb(0_0_0/0.5)] lg:w-fit lg:max-w-none">
      {/* Outside the home link: a button cannot sit inside a link. */}
      <PortraitTrigger data-docked={docked ? "" : undefined} className="nav-avatar press flex h-11 shrink-0 cursor-zoom-in items-center overflow-hidden rounded-full">
        <Photo src="/me/sahan-mark.webp" alt="" width={32} height={32} sizes="32px" loading="eager" className="portrait-ground size-8 rounded-full" />
      </PortraitTrigger>
      <Link href="/" className="mr-1 inline-flex min-h-11 items-center text-[15px] font-bold uppercase tracking-[0.04em] lg:mr-3">
        {title}
      </Link>

      {/* The brand already links home, and the button already goes to its page. */}
      <div className="hidden items-center gap-0.5 lg:flex">
        {menu
          .filter((item) => item.href !== "/" && item.href !== action.href)
          .map((item) => (
            <NavItem key={item.href} item={item} current={isCurrentPage(pathname, item.href)} />
          ))}
      </div>

      <div className="ml-auto flex items-center gap-1 lg:ml-3">
        <CommandPaletteTrigger collapse="always" className="size-11 justify-center border-transparent bg-transparent text-white/80" />
        <div className="hidden lg:block">
          <ThemeSwitch />
        </div>
        <Link href={action.href} className="nav-cta btn btn-sm hidden s480:inline-flex lg:ml-1">
          {action.label}
        </Link>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={opened}
          aria-controls="mobile-nav-drawer"
          aria-label={opened ? "Close navigation" : "Open navigation"}
          className="press flex h-11 w-11 items-center justify-center rounded-full text-white/90 lg:hidden"
        >
          <Icon lucideIconName="Menu" className="size-6" />
        </button>
      </div>
    </nav>
  );
};

export default NavBar;

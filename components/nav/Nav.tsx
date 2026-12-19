"use client";

import React from "react";
import ThemeSwitch from "../theme/theme-switch";
import Link from "next/link";
import Icon from "@/components/icons/Icon";
import { SiteNavigations } from "@/config/nav";
import NavItem from "./NavItem";
import { CommandPaletteTrigger } from "@/components/common/CommandPalette";

const NavBar = ({ title, currentPath, opened, toggle }: NavBarProps) => {
  return (
    <nav className="flex items-center justify-between w-full relative ">
      {/* LEFT */}
      <div className="z-[50]">
        <Link href={"/"} className="font-bold uppercase text-xl text-green-700 dark:text-green-500">
          {title}
        </Link>
      </div>

      {/* CENTER lg */}
      <div className="absolute hidden-md-flex-lg flex-col items-center w-full z-[10]">
        <div className="flex h-[42px] items-center gap-[2px] rounded-full border border-black/[0.08] bg-black/[0.04] p-[3px] text-[14px] backdrop-blur-md dark:border-white/[0.12] dark:bg-[#141414]/80 dark:shadow-[0_2px_12px_rgba(0,0,0,0.4)]">
          {/* Contact sits in the pill until the "Start a project" button has room (1280). */}
          {SiteNavigations.sidebar.map((item) => (
            <NavItem
              key={item.title}
              currentPath={currentPath}
              title={item.title}
              className={SiteNavigations.navbar.includes(item) ? "" : "s1280:hidden"}
            />
          ))}
        </div>
      </div>

      {/* CENTER md: in the header's flow, so on tablets it can never slide under the right-hand controls. */}
      <div className="hidden md:flex min-w-0 flex-1 justify-center px-3 z-[10]">
        <div className="flex h-[42px] items-center gap-[2px] rounded-full border border-black/[0.08] bg-black/[0.04] p-[3px] text-[14px] backdrop-blur-md dark:border-white/[0.12] dark:bg-[#141414]/80 dark:shadow-[0_2px_12px_rgba(0,0,0,0.4)]">
          {/* The logo already links home; dropping Home gives the pill room beside it. */}
          {SiteNavigations.sidebar.filter((item) => item.path !== "/").map((item) => (
            <NavItem
              key={item.title}
              currentPath={currentPath}
              title={item.title}
              className="md:px-3"
            />
          ))}
        </div>
      </div>

      {/* RIGHT */}
      <div className="hidden-sm-flex-lg items-center gap-6 z-[50]">
        <CommandPaletteTrigger collapse="xl" />
        <ThemeSwitch />
        {/* Below 1280 the centred pill reaches the theme switch; Contact is in the pill there. */}
        <Link
          href="/contact"
          className="btn btn-primary btn-sm hidden s1280:inline-flex"
        >
          Start a project
        </Link>
      </div>

      {/* MENUBAR */}
      <div className="flex-sm-hidden-lg items-center gap-1">
        <CommandPaletteTrigger collapse="always" className="border-transparent bg-transparent text-black/80 dark:text-white/90" />
        <button
          type="button"
          onClick={toggle}
          aria-expanded={opened}
          aria-controls="mobile-nav-drawer"
          aria-label={opened ? "Close navigation" : "Open navigation"}
          className="press flex h-11 w-11 items-center justify-center rounded-full text-black/80 dark:text-white/90"
        >
          <Icon lucideIconName="Menu" className="size-6" />
        </button>
      </div>
    </nav>
  );
};

export default NavBar;

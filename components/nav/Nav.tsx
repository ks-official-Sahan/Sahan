"use client";

import React from "react";
import ThemeSwitch from "../theme/theme-switch";
import Link from "next/link";
import Icon from "@/components/icons/Icon";
import { SiteNavigations } from "@/config/nav";
import NavItem from "./NavItem";
import CommandPalette, { type CommandGroup } from "@/components/common/CommandPalette";

const PALETTE: CommandGroup[] = [
  { heading: "Pages", items: SiteNavigations.sidebar.map((r) => ({ id: r.path, label: r.title, href: r.path })) },
  {
    heading: "Work with me",
    items: [
      { id: "start", label: "Start a project", href: "/contact", keywords: "hire contact freelance quote" },
      { id: "cv", label: "View CV", href: "/cv", keywords: "resume experience" },
    ],
  },
];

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
          {SiteNavigations.navbar.map((item) => (
            <NavItem
              key={item.title}
              currentPath={currentPath}
              title={item.title}
            />
          ))}
        </div>
      </div>

      {/* CENTER md */}
      <div className="absolute hidden md:flex flex-col items-center w-full z-[10]">
        <div className="flex h-[42px] items-center gap-[2px] rounded-full border border-black/[0.08] bg-black/[0.04] p-[3px] text-[14px] backdrop-blur-md dark:border-white/[0.12] dark:bg-[#141414]/80 dark:shadow-[0_2px_12px_rgba(0,0,0,0.4)]">
          {SiteNavigations.sidebar.map((item) => (
            <NavItem
              key={item.title}
              currentPath={currentPath}
              title={item.title}
            />
          ))}
        </div>
      </div>

      {/* RIGHT */}
      <div className="hidden-sm-flex-lg items-center gap-6 z-[50]">
        <CommandPalette groups={PALETTE} placeholder="Search pages…" />
        <ThemeSwitch />
        <Link
          href="/contact"
          className="btn btn-primary btn-sm md:hidden"
        >
          Start a project
        </Link>
      </div>

      {/* MENUBAR */}
      <div className="flex-sm-hidden-lg">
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

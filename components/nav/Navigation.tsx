"use client";

import { useCallback, useEffect, useState } from "react";
import WrapperBody from "../wrappers/WrapperBody";
import { usePathname } from "next/navigation";
import { Site } from "@/config/site";
import SideBar from "./SideBar";
import NavBar from "./Nav";

/** `menu` and `action` come from the CMS (Site-wide, Menus). */
const Navigation = ({ menu, action }: { menu: NavLink[]; action: NavLink }) => {
  const [compact, setCompact] = useState(false);
  const pathname = usePathname();

  // The path the menu was opened on, so arriving anywhere else closes it: the layout
  // stays mounted across a navigation and would otherwise keep the new page inert.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const opened = openedOn === pathname;
  // Forget it on arrival, or going Back would open the menu again.
  if (openedOn !== null && !opened) setOpenedOn(null);
  const toggle = useCallback(() => setOpenedOn((value) => (value === pathname ? null : pathname)), [pathname]);
  const close = useCallback(() => setOpenedOn(null), []);

  // The menu button is gone from 1024px up: do not leave the page inert behind it.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onChange = () => desktop.matches && close();
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, [close]);

  // Large-title pattern: once the page scrolls the header tightens into a
  // solid bar instead of hiding, so navigation never vanishes mid-page.
  // React bails out when the boolean is unchanged, so this is not a render per scroll event.
  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      {/* Drawer --> SideBar. Rendered as a sibling of the header, not a
          child: the header hides and slides in via a CSS `transform`, and
          a transformed ancestor becomes the containing block for any
          `position: fixed` descendant (CSS spec), which silently broke this
          drawer's viewport-relative sizing when it was nested inside — its
          width/height resolved against the header's own box instead of the
          viewport. Mantine's original Drawer never hit this because it
          portals to document.body; this sidesteps the same problem by simply
          not being a descendant of the transformed element. */}
      <SideBar
        title={Site.siteName}
        opened={opened}
        close={close}
        menu={menu}
        action={action}
        pathname={pathname}
      />

      {/* .site-header (style/globals.css) plays the slide-in from CSS, so the
          header is on screen from the first paint rather than after
          hydration; data-compact drives the scrolled bar. Motion is switched
          off under prefers-reduced-motion. */}
      {/* inert, not only faded: the island sets pointer-events itself, so while invisible it
          still took the taps meant for the drawer's theme switch under it. */}
      <header data-compact={compact} inert={opened} className="site-header pointer-events-none fixed top-0 z-[100] w-full">
        <WrapperBody>
          <NavBar
            title={Site.siteName}
            menu={menu}
            action={action}
            pathname={pathname}
            opened={opened}
            toggle={toggle}
          />
        </WrapperBody>
      </header>
    </>
  );
};

export default Navigation;

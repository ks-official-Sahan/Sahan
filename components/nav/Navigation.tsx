"use client";

import { useCallback, useEffect, useState } from "react";
import WrapperBody from "../wrappers/WrapperBody";
import { usePathname } from "next/navigation";
import { Site } from "@/config/site";
import SideBar from "./SideBar";
import NavBar from "./Nav";

const SECTIONS = new Set(["about", "works", "updates", "blog", "contact"]);

// Active nav section from the first path segment, so nested pages such as
// /updates/<slug> keep their section lit. Derived during render, so the
// server HTML already carries the active state. On Vercel, the ISR re-render of
// `/` sees its canonical URL as `/index` (a local `next build` does not);
// matching only `/` made the drawer's active dot differ from the client, a
// #418 that threw away and re-rendered the whole body.
const sectionFor = (path: string) => {
  if (path === "/" || path === "/index") return "home";
  const first = path.split("/")[1] ?? "";
  return SECTIONS.has(first) ? first : "";
};

const Navigation = () => {
  const [compact, setCompact] = useState(false);
  const currentPath = sectionFor(usePathname());

  const [opened, setOpened] = useState(false);
  const toggle = useCallback(() => setOpened((value) => !value), []);
  const close = useCallback(() => setOpened(false), []);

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
        currentPath={currentPath}
      />

      {/* .site-header (style/globals.css) plays the slide-in from CSS, so the
          header is on screen from the first paint rather than after
          hydration; data-compact drives the scrolled bar. Motion is switched
          off under prefers-reduced-motion. */}
      <header data-compact={compact} className="site-header pointer-events-none fixed top-0 z-[100] w-full">
        <WrapperBody>
          <NavBar
            title={Site.siteName}
            currentPath={currentPath}
            opened={opened}
            toggle={toggle}
          />
        </WrapperBody>
      </header>
    </>
  );
};

export default Navigation;

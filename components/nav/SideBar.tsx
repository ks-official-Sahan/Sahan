"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef } from "react";
import Icon from "@/components/icons/Icon";
import { useSwipeToClose } from "@/lib/use-swipe-to-close";
import ThemeSwitch from "../theme/theme-switch";
import { SiteNavigations } from "@/config/nav";
import { Site } from "@/config/site";
import LinkPendingHint from "./LinkPendingHint";

// Push, don't cover: the menu is a full-screen layer underneath <main>, its items in a
// right-hand column by the burger. Opening lifts the page off it as a rounded card of
// exactly what was on screen, shrunk to 86% and slid left (style/globals.css
// .site-page). role="dialog" + aria-modal, a focus trap, Escape, and focus returned to
// the burger keep it a WCAG 2.2 AA modal; the page is inert while open, so a tap on the
// card falls through to this layer and closes it.
const SideBar = ({ currentPath, title, opened, close }: SideBarProps) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const unclip = useRef<number | undefined>(undefined);

  // The page follows a swipe: same push math as the CSS, scaled by progress.
  const followSwipe = useCallback((progress: number | null) => {
    const root = document.documentElement;
    const page = document.querySelector<HTMLElement>(".site-page");
    if (progress === null) {
      delete root.dataset.navDragging;
      if (page) page.style.transform = "";
      return;
    }
    root.dataset.navDragging = "";
    if (page) page.style.transform = `translateX(calc((var(--drawer-w) + 16px) * ${-progress})) scale(${1 - 0.14 * progress})`;
  }, []);
  const travel = useCallback(() => (columnRef.current?.offsetWidth ?? 0) + 16, []);
  useSwipeToClose(panelRef, { enabled: opened, onClose: close, onProgress: followSwipe, side: "right", moveSelf: false, travel });

  // Body scroll lock while open. Pad the body by the scrollbar width it
  // hides, so a page with a persistent scrollbar does not shift sideways.
  useEffect(() => {
    if (!opened) return;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    // Clip the page to what is on screen first, flush styles, then open: the card's
    // corners round in from square instead of snapping, and it scales around the
    // middle of the viewport, so the visible part stays put.
    const root = document.documentElement;
    const page = document.querySelector<HTMLElement>(".site-page");
    clearTimeout(unclip.current);
    if (page) {
      const top = -page.getBoundingClientRect().top;
      root.style.setProperty("--nav-clip-t", `${top}px`);
      root.style.setProperty("--nav-clip-b", `${Math.max(0, page.offsetHeight - top - window.innerHeight)}px`);
      root.style.setProperty("--nav-origin-y", `${top + window.innerHeight / 2}px`);
      root.dataset.navClip = "";
      void getComputedStyle(page).clipPath;
      page.inert = true;
    }
    root.dataset.navOpen = "";
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
      delete root.dataset.navOpen;
      if (page) page.inert = false;
      // Drop the clip once the card has settled back to full size (the 480ms push).
      unclip.current = window.setTimeout(() => delete root.dataset.navClip, 520);
    };
  }, [opened]);

  // Move focus into the panel on open, back to the menu button on close. By id, not
  // document.activeElement: Safari does not focus a tapped button, and the header is
  // already inert when this runs.
  useEffect(() => {
    if (opened) closeButtonRef.current?.focus();
    else if (wasOpen.current) document.querySelector<HTMLElement>('[aria-controls="mobile-nav-drawer"]')?.focus({ preventScroll: true });
    wasOpen.current = opened;
  }, [opened]);

  // Escape closes; Tab is trapped inside the panel while open.
  useEffect(() => {
    if (!opened) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [opened, close]);

  return (
    <div
      ref={panelRef}
      id="mobile-nav-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} navigation`}
      // Unreachable by keyboard/AT while closed; it stays mounted so its close can play.
      inert={!opened}
      data-open={opened}
      // Taps on the inert page card fall through to here: tap outside the menu closes it.
      // So does a link to the page already open, which changes no path to close it by.
      onClick={(event) => {
        const link = (event.target as Element).closest("a");
        if (event.target === event.currentTarget || link?.pathname === window.location.pathname) close();
      }}
      className="site-drawer fixed inset-x-0 top-0 z-[1] h-dvh bg-bBG"
    >
      <div
        ref={columnRef}
        className="absolute inset-y-0 right-0 flex w-[var(--drawer-w)] flex-col pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-1 pr-[max(1rem,env(safe-area-inset-right))] pt-3"
      >
        <div className="drawer-item flex items-center justify-between gap-2" style={{ "--i": 0 } as React.CSSProperties}>
          <ThemeSwitch />
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            aria-label="Close navigation"
            className="press flex size-11 shrink-0 items-center justify-center rounded-full border border-black/15 text-black/80 dark:border-white/20 dark:text-white/90"
          >
            <Icon name="x" className="size-[18px]" />
          </button>
        </div>

        {/* Big rows, right-aligned under the thumb and pushed to the bottom; hairlines group them. */}
        <nav aria-label="Site" className="-mr-1 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pr-1">
          <ul className="mt-auto flex flex-col pt-6">
            {SiteNavigations.sidebar.map((item, index) => {
              const current = currentPath === item.title.toLowerCase();
              return (
                <li key={item.title} className="drawer-item border-b border-black/10 dark:border-white/10" style={{ "--i": index + 1 } as React.CSSProperties}>
                  <Link
                    href={item.path}
                    aria-current={current ? "page" : undefined}
                    className="press relative flex min-h-14 items-center justify-end gap-3 py-2 text-right text-[26px] font-bold uppercase leading-none tracking-[-0.01em] text-black/50 transition-colors hover:text-black aria-[current=page]:text-black dark:text-white/50 dark:hover:text-white dark:aria-[current=page]:text-white"
                  >
                    {current && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-bCHIPSELECTED shadow-[0_0_12px_#91FF00]" />}
                    {item.title}
                    <LinkPendingHint />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Ends on the main action: big, last, closest to the thumb. */}
        <div className="drawer-item flex flex-col items-end gap-4 pt-5" style={{ "--i": SiteNavigations.sidebar.length + 1 } as React.CSSProperties}>
          <div className="-mr-2.5 flex">
            <a href={Site.whatsAppUrl} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp (opens in a new tab)" className="press grid size-11 place-items-center rounded-full text-secondaryT transition-colors hover:text-black dark:hover:text-white">
              <Icon name="whatsapp" className="size-5" />
            </a>
            <a href={Site.telegramUrl} target="_blank" rel="noopener noreferrer" aria-label="Telegram (opens in a new tab)" className="press grid size-11 place-items-center rounded-full text-secondaryT transition-colors hover:text-black dark:hover:text-white">
              <Icon name="brand-telegram" className="size-5" />
            </a>
            <a href={`mailto:${Site.email}`} aria-label="Email" className="press grid size-11 place-items-center rounded-full text-secondaryT transition-colors hover:text-black dark:hover:text-white">
              <Icon name="mail-filled" className="size-5" />
            </a>
          </div>
          <Link
            href="/contact"
            className="press flex h-12 w-full items-center justify-between gap-2 whitespace-nowrap rounded-full bg-bCHIPSELECTED pl-4 pr-1.5 text-[15px] font-semibold text-black shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_0_24px_rgba(145,255,0,0.25)]"
          >
            Start a project
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-black text-bICON">
              <Icon name="arrow-narrow-right" className="size-4" />
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default SideBar;

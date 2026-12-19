"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useSyncExternalStore, type ReactNode } from "react";

import { ShortcutKeys } from "@/components/common/CommandPalette";

import { isActive } from "@/lib/admin/active";
import { cn } from "@/lib/utils";

export interface NavItemView {
  href: string;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  /** Sub-pages, the first being the item's own page. Hidden in the icon rail. */
  children?: Array<{ href: string; label: string }>;
}

export interface NavSectionView {
  id: string;
  label: string | null;
  items: NavItemView[];
}

// Which sections the user folded away, and which items they opened, remembered
// per browser. A small store over localStorage, so every Nav on the page
// (sidebar and mobile sheet) agrees and the server render (defaults) never mismatches.
const CLOSED_KEY = "admin:nav-closed";
const OPEN_KEY = "admin:nav-open";
const STORE_EVENT = "admin:nav-store";
const subscribeStore = (notify: () => void) => {
  window.addEventListener(STORE_EVENT, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(STORE_EVENT, notify);
    window.removeEventListener("storage", notify);
  };
};
const readKey = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
function writeKey(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, ids.join(","));
  } catch {
    // storage blocked: the fold still works until reload
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}
const toggled = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** A sub-page is current on its own path; the item's own page ("Overview") only on an exact match. */
const childActive = (pathname: string, parentHref: string, href: string) =>
  href === parentHref ? pathname === href : isActive(pathname, href);

/**
 * The admin navigation: grouped links, the current page marked. Each labelled
 * group folds from its heading; the group holding the current page always
 * stays open, so the marker is never hidden. `collapsed` is the icon rail:
 * labels stay in the accessibility tree and groups do not fold there.
 */
export default function Nav({
  sections,
  collapsed = false,
  onNavigate,
}: {
  sections: NavSectionView[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const idPrefix = useId();
  const closed = useSyncExternalStore(subscribeStore, () => readKey(CLOSED_KEY), () => "").split(",").filter(Boolean);
  const opened = useSyncExternalStore(subscribeStore, () => readKey(OPEN_KEY), () => "").split(",").filter(Boolean);

  return (
    <nav aria-label="Admin" className={"flex flex-col gap-3"}>
      {sections.map((section) => {
        const headingId = `${idPrefix}-${section.id}`;
        const listId = `${headingId}-list`;
        const holdsCurrent = section.items.some((item) => isActive(pathname, item.href));
        const folded = Boolean(section.label) && !collapsed && !holdsCurrent && closed.includes(section.id);
        return (
          <div key={section.id}>
            {section.label && !collapsed ? (
              <button
                type="button"
                id={headingId}
                aria-expanded={!folded}
                aria-controls={listId}
                // The open group of the current page cannot fold: say so instead of ignoring the click.
                aria-disabled={holdsCurrent || undefined}
                onClick={() => {
                  if (holdsCurrent) return;
                  writeKey(CLOSED_KEY, toggled(closed, section.id));
                }}
                className={cn(
                  "group/head flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold text-muted-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  !holdsCurrent && "hover:bg-accent hover:text-foreground"
                )}
              >
                <span className="flex-1">{section.label}</span>
                {folded ? <span className="tabular-nums text-muted-foreground">{section.items.length}</span> : null}
                {holdsCurrent ? null : (
                  <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-3.5 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none", folded && "-rotate-90")}>
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            ) : section.label ? (
              <>
                <p id={headingId} className="sr-only">
                  {section.label}
                </p>
                <div aria-hidden="true" className="mx-2 mb-2 h-px bg-border" />
              </>
            ) : null}
            {/* Accordion: grows and makes room (grid rows 0fr to 1fr), no measured heights. */}
            <div
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                folded ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"
              )}
              inert={folded}
            >
              <ul id={listId} aria-labelledby={section.label ? headingId : undefined} className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
                {section.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  const children = collapsed ? undefined : item.children;
                  // With a sub-list, the current marker sits on the sub-page; the parent only reads as "you are in here".
                  const marked = active && !children;
                  const subOpen = Boolean(children) && (active || opened.includes(item.href));
                  const subId = `${idPrefix}-sub-${item.href.replaceAll("/", "-")}`;
                  return (
                    <li key={item.href}>
                      <div className="relative">
                        <Link
                          href={item.href}
                          aria-current={marked ? "page" : undefined}
                          aria-keyshortcuts={item.shortcut}
                          onClick={onNavigate}
                          data-rail-tip={collapsed ? item.label : undefined}
                          className={cn(
                            // 40px rows the full width of the rail: a wide path to steer along.
                            "group/nav flex min-h-10 items-center gap-3 rounded-lg text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            collapsed ? "justify-center px-0" : "px-3",
                            children && "pr-11",
                            marked
                              ? "bg-primary/[0.13] font-semibold text-foreground [&_svg]:text-primary"
                              : active
                                ? "font-semibold text-foreground hover:bg-accent [&_svg]:text-primary"
                                : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                          )}
                        >
                          {item.icon}
                          <span className={collapsed ? "sr-only" : "min-w-0 flex-1 truncate"}>{item.label}</span>
                          {/* Teach the keys where people already look: on hover or focus, fine pointers only. */}
                          {item.shortcut && !active && !collapsed ? (
                            <ShortcutKeys
                              shortcut={item.shortcut}
                              className="hidden opacity-0 transition-opacity duration-150 group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100 [@media(hover:hover)]:flex"
                            />
                          ) : null}
                        </Link>
                        {children ? (
                          <button
                            type="button"
                            aria-expanded={subOpen}
                            aria-controls={subId}
                            aria-label={`${item.label} pages`}
                            // The sub-list of the current page stays open, so its marker is never hidden.
                            aria-disabled={active || undefined}
                            onClick={() => {
                              if (!active) writeKey(OPEN_KEY, toggled(opened, item.href));
                            }}
                            className={cn(
                              "absolute inset-y-1 right-1 flex w-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              !active && "hover:bg-background hover:text-foreground"
                            )}
                          >
                            <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-3.5 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none", !subOpen && "-rotate-90")}>
                              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        ) : null}
                      </div>
                      {children ? (
                        <div
                          className={cn(
                            "grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                            subOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                          )}
                          inert={!subOpen}
                        >
                          {/* Indented under the parent's icon, joined by a guide line: the hierarchy reads at a glance. */}
                          <ul id={subId} aria-label={item.label} className="ml-[1.375rem] flex min-h-0 flex-col gap-0.5 overflow-hidden border-l border-border pl-2">
                            {children.map((child, index) => {
                              const current = childActive(pathname, item.href, child.href);
                              return (
                                <li key={child.href} className={index === 0 ? "pt-0.5" : undefined}>
                                  <Link
                                    href={child.href}
                                    aria-current={current ? "page" : undefined}
                                    onClick={onNavigate}
                                    className={cn(
                                      "flex min-h-9 items-center rounded-md px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                      current
                                        ? "bg-primary/[0.13] font-semibold text-foreground"
                                        : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                                    )}
                                  >
                                    <span className="min-w-0 flex-1 truncate">{child.label}</span>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

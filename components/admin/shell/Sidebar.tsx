import Link from "next/link";

import Icon from "@/components/icons/Icon";
import { ADMIN_HOME } from "@/lib/admin/active";
import { cn } from "@/lib/utils";

import BrandMark from "./BrandMark";
import Nav, { type NavSectionView } from "./Nav";
import RailTooltip from "./RailTooltip";
import ShortcutHint from "./ShortcutHint";

/**
 * Fixed sidebar for widths from 1024px up (smaller screens use MobileNav). It
 * never scrolls with the page; a long nav scrolls inside it. Collapsed, it
 * shows icons only, with each label kept for screen readers and shown beside
 * the icon on hover or keyboard focus (RailTooltip).
 */
export default function Sidebar({
  sections,
  collapsed,
  onToggle,
}: {
  sections: NavSectionView[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <aside
      id="admin-rail"
      className="fixed inset-y-0 left-0 z-40 hidden w-[var(--admin-sidebar)] flex-col border-r border-border bg-card transition-[width] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none lg:flex"
      aria-label="Admin sidebar"
    >
      <div className={cn("flex h-14 shrink-0 items-center", collapsed ? "justify-center px-2" : "px-4")}>
        <Link
          href={ADMIN_HOME}
          data-rail-tip={collapsed ? "Sahan Admin" : undefined}
          aria-label={collapsed ? "Sahan Admin" : undefined}
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {collapsed ? (
            <BrandMark />
          ) : (
            <>
              <BrandMark />
              Sahan
              <span className="text-sm font-medium text-muted-foreground">Admin</span>
            </>
          )}
        </Link>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-4", collapsed ? "px-2" : "px-3")}>
        <Nav sections={sections} collapsed={collapsed} />
      </div>
      <div className={cn("shrink-0 border-t border-border p-2", collapsed && "flex justify-center")}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-keyshortcuts="Control+B Meta+B"
          data-rail-tip={collapsed ? "Expand sidebar" : undefined}
          className={cn(
            "flex h-10 items-center gap-3 rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed ? "w-10 justify-center" : "w-full px-3"
          )}
        >
          <Icon lucideIconName={collapsed ? "PanelLeftOpen" : "PanelLeftClose"} />
          <span className={collapsed ? "sr-only" : "flex-1 text-left"}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
          {/* Teach the shortcut where people click. */}
          {collapsed ? null : <ShortcutHint letter="B" />}
        </button>
      </div>
      {collapsed ? <RailTooltip rootId="admin-rail" /> : null}
    </aside>
  );
}

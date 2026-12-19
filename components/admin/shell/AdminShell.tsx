import type { ReactNode } from "react";

import CommandPalette, { type CommandGroup } from "@/components/common/CommandPalette";
import Icon from "@/components/icons/Icon";
import Toaster from "@/components/admin/ui/Toaster";
import { commandsFor, navFor } from "@/lib/admin/nav";
import type { Permission } from "@/lib/auth/permissions";

import type { NavSectionView } from "./Nav";
import AdminFrame from "./AdminFrame";
import SessionHeartbeat from "./SessionHeartbeat";
import Topbar from "./Topbar";
import type { UserMenuUser } from "./UserMenu";

// Icons cross the server to client boundary as rendered elements, so the client
// nav never imports the full nav config.
function toView(permissions: readonly Permission[]): NavSectionView[] {
  return navFor(permissions).map((section) => ({
    id: section.id,
    label: section.label,
    items: section.items.map(({ href, label, icon, shortcut, children }) => ({
      href,
      shortcut,
      label,
      icon: <Icon name={icon} />,
      children: children?.map((child) => ({ href: child.href, label: child.label })),
    })),
  }));
}

// Palette groups: the sidebar's pages, then deep pages and "new" forms, all
// filtered by the same permissions the pages enforce.
function toCommands(permissions: readonly Permission[], sections: NavSectionView[]): CommandGroup[] {
  const commands = commandsFor(permissions);
  const pick = (kind: "create" | "page") =>
    commands.filter((command) => command.kind === kind).map(({ href, label, keywords, shortcut }) => ({ id: href, label, href, keywords, shortcut }));
  return [
    { heading: "Create", items: pick("create") },
    ...sections.map((section) => ({
      heading: section.label ?? "Go to",
      items: section.items.map((item) => ({ id: item.href, label: item.label, href: item.href, icon: item.icon, shortcut: item.shortcut })),
    })),
    { heading: "Go to", items: pick("page") },
    { heading: "Site", items: [{ id: "view-site", label: "View public site", href: "/", newTab: true, keywords: "open website home" }] },
  ];
}

/**
 * Frame of every signed-in admin page: skip link, sidebar, top bar, main
 * landmark, session heartbeat and toasts. It receives the permissions of the
 * current user and shows only the links they may use.
 */
export default async function AdminShell({
  permissions,
  user,
  collapsed,
  children,
}: {
  permissions: readonly Permission[];
  user: UserMenuUser;
  /** The sidebar starts collapsed (the SIDEBAR_COOKIE, read by the caller). */
  collapsed: boolean;
  children: ReactNode;
}) {
  const sections = toView(permissions);

  return (
    <div className="admin-root min-h-dvh bg-background text-foreground">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-background focus:outline-none"
      >
        Skip to content
      </a>
      <AdminFrame sections={sections} initialCollapsed={collapsed}>
        <Topbar sections={sections} user={user} />
        <main id="admin-main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none s768:px-8 s768:py-8">
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </AdminFrame>
      <CommandPalette groups={toCommands(permissions, sections)} recentKey="admin:palette-recent" placeholder="Go to a page or run an action…" />
      <SessionHeartbeat />
      <Toaster />
    </div>
  );
}

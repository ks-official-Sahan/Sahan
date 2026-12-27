import type { ItshoverIconName } from "@/components/icons/Icon";
import type { Permission } from "@/lib/auth/permissions";

import { ADMIN_HOME, AI_ACTIVITY, AI_BLOG, AI_CHAINS, AI_HISTORY, AI_HOME, AI_PROVIDERS, AI_TOPICS } from "./active";

// Admin navigation, typed against the permission catalogue. The server filters
// it per user before anything reaches the browser (docs/plan/admin-cms-adr.md,
// sections 4.3 and 9). Hiding a link is a courtesy: every page and action still
// enforces its own permission.

export type AdminNavGroupId =
  | "overview"
  | "content"
  | "audience"
  | "ai"
  | "access"
  | "system"
  | "account";

export interface AdminNavGroup {
  id: AdminNavGroupId;
  /** Heading shown above the group. `null` means no heading. */
  label: string | null;
}

export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  { id: "overview", label: null },
  { id: "content", label: "Content" },
  { id: "audience", label: "Audience" },
  { id: "ai", label: "AI" },
  { id: "access", label: "Access" },
  { id: "system", label: "System" },
  { id: "account", label: null },
];

export interface AdminNavItem {
  href: string;
  label: string;
  icon: ItshoverIconName;
  /** Permission that shows the link (any one of a list). `null` means every signed-in user. */
  permission: Permission | readonly Permission[] | null;
  /** A second permission the link needs as well. */
  alsoNeeds?: Permission;
  group: AdminNavGroupId;
  /** Two keys pressed in turn, e.g. "g l" (go to Leads). Unique across nav and commands (nav.test.ts). */
  shortcut?: string;
  /** Sub-pages listed under the item. The first is the item's own page ("Overview"), when it has one. */
  children?: readonly AdminNavChild[];
}

export interface AdminNavChild {
  href: string;
  label: string;
  permission: Permission;
}

/** Declared in display order: groups first, then items inside each group. */
export const ADMIN_NAV: readonly AdminNavItem[] = [
  { href: ADMIN_HOME, label: "Dashboard", icon: "layout-dashboard", permission: "viewDashboard", group: "overview", shortcut: "g d" },
  { href: "/admin/content", label: "Pages", icon: "file-description", permission: "editPages", group: "content", shortcut: "g p" },
  {
    href: "/admin/works",
    label: "Works",
    icon: "stack-3",
    permission: "editCollections",
    group: "content",
    shortcut: "g w",
    children: [
      { href: "/admin/works", label: "Overview", permission: "editCollections" },
      { href: "/admin/works/projects", label: "Projects", permission: "editCollections" },
      { href: "/admin/works/experience", label: "Experience", permission: "editCollections" },
      { href: "/admin/works/services", label: "Services", permission: "editCollections" },
      { href: "/admin/works/skills", label: "Skills", permission: "editCollections" },
    ],
  },
  { href: "/admin/blog", label: "Blog", icon: "book", permission: "viewBlog", group: "content", shortcut: "g b" },
  {
    href: "/admin/media",
    label: "Media",
    icon: "camera",
    permission: "viewMedia",
    group: "content",
    shortcut: "g m",
    children: [
      { href: "/admin/media", label: "Overview", permission: "viewMedia" },
      { href: "/admin/media/library", label: "Library", permission: "viewMedia" },
      { href: "/admin/media/chain", label: "Upload chain", permission: "manageMediaAccounts" },
      { href: "/admin/media/accounts", label: "Accounts", permission: "manageMediaAccounts" },
      { href: "/admin/media/moves", label: "Moves", permission: "manageMediaAccounts" },
    ],
  },
  { href: "/admin/trash", label: "Trash", icon: "trash", permission: ["deleteBlog", "deleteMedia", "publishCollections"], group: "content", shortcut: "g t" },
  { href: "/admin/leads", label: "Leads", icon: "mail-filled", permission: "viewLeads", group: "audience", shortcut: "g l" },
  { href: "/admin/feedback", label: "Feedback", icon: "message-circle", permission: "feedback:read", group: "audience" },
  { href: AI_HOME, label: "Overview", icon: "sparkles", permission: "viewAi", group: "ai" },
  { href: AI_PROVIDERS, label: "Providers", icon: "plug-connected", permission: "viewAi", group: "ai" },
  { href: AI_CHAINS, label: "Chains", icon: "layers", permission: "viewAi", group: "ai" },
  { href: AI_ACTIVITY, label: "Activity", icon: "chart-line", permission: "viewAi", group: "ai" },
  { href: AI_HISTORY, label: "History", icon: "history-circle", permission: "viewAi", group: "ai" },
  { href: AI_BLOG, label: "Blog writer", icon: "pen", permission: ["manageAi", "manageSettings", "publishBlog"], group: "ai" },
  { href: AI_TOPICS, label: "Topics", icon: "file-description", permission: "generateAI", alsoNeeds: "editBlog", group: "ai" },
  {
    href: "/admin/chatbot",
    label: "Chatbot",
    icon: "brain-circuit",
    permission: "viewChatHistory",
    group: "ai",
    shortcut: "g c",
    children: [
      { href: "/admin/chatbot", label: "Overview", permission: "viewChatHistory" },
      { href: "/admin/chatbot/conversations", label: "Conversations", permission: "viewChatHistory" },
      { href: "/admin/chatbot/knowledge", label: "Knowledge", permission: "manageChatbotTraining" },
      { href: "/admin/chatbot/training", label: "Training", permission: "manageChatbotTraining" },
      { href: "/admin/chatbot/improvements", label: "Improvements", permission: "manageChatbotTraining" },
      { href: "/admin/chatbot/settings", label: "Settings", permission: "manageChatbot" },
      { href: "/admin/chatbot/playground", label: "Playground", permission: "manageChatbot" },
    ],
  },
  { href: "/admin/users", label: "Users", icon: "users", permission: "viewUsers", group: "access", shortcut: "g u" },
  { href: "/admin/roles", label: "Roles", icon: "shield-check", permission: "managePermissions", group: "access", shortcut: "g r" },
  { href: "/admin/sessions", label: "Sessions", icon: "wifi", permission: "viewSessions", group: "access", shortcut: "g s" },
  { href: "/admin/audit", label: "Audit log", icon: "history-circle", permission: "viewAuditLogs", group: "access", shortcut: "g a" },
  { href: "/admin/settings", label: "Settings", icon: "gear", permission: "manageSettings", group: "system", shortcut: "g ," },
  { href: "/admin/emails", label: "Emails", icon: "send", permission: "viewEmails", group: "system", shortcut: "g e" },
  { href: "/admin/webhooks", label: "Webhooks", icon: "plug-connected", permission: "manageWebhooks", group: "system", shortcut: "g h" },
  { href: "/admin/api-clients", label: "API clients", icon: "github", permission: "manageApiClients", group: "system", shortcut: "g k" },
  { href: "/admin/backups", label: "Backups", icon: "save", permission: "manageBackups", group: "system", shortcut: "g x" },
  { href: "/admin/monitoring", label: "Monitoring", icon: "globe", permission: "monitoring:read", group: "system", shortcut: "g o" },
  { href: "/admin/account", label: "Account", icon: "user", permission: null, group: "account", shortcut: "g y" },
];

export interface AdminNavSection extends AdminNavGroup {
  items: AdminNavItem[];
}

const allows = (needed: AdminNavItem["permission"], allowed: ReadonlySet<Permission>) =>
  needed === null || (typeof needed === "string" ? allowed.has(needed) : needed.some((permission) => allowed.has(permission)));

/** The sections a user holding these permissions may see. Empty sections are dropped. */
export function navFor(granted: Iterable<Permission>): AdminNavSection[] {
  const allowed = new Set<Permission>(granted);
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: ADMIN_NAV.filter((item) => item.group === group.id && allows(item.permission, allowed) && (!item.alsoNeeds || allowed.has(item.alsoNeeds))).map((item) => {
      if (!item.children) return item;
      // A lone sub-page that is the item's own page says nothing new: drop the sub-list.
      const children = item.children.filter((child) => allowed.has(child.permission));
      return { ...item, children: children.some((child) => child.href !== item.href) ? children : undefined };
    }),
  })).filter((section) => section.items.length > 0);
}

export interface AdminCommand {
  href: string;
  label: string;
  /** Extra words the command palette should match (never shown). */
  keywords: string;
  /** The permission the target page's requirePermission() asks for (nav.test.ts checks they agree). */
  permission: Permission;
  kind: "create" | "page";
  shortcut?: string;
}

/**
 * Command-palette entries beyond the sidebar: deep pages and "new" forms.
 * Filtered like the nav, so the palette never offers a page that would 404.
 */
export const ADMIN_COMMANDS: readonly AdminCommand[] = [
  { kind: "create", href: "/admin/blog/new", label: "New post", keywords: "blog write article draft", permission: "editBlog", shortcut: "n p" },
  { kind: "create", href: "/admin/works/projects/new", label: "New project", keywords: "work portfolio case study", permission: "editCollections", shortcut: "n j" },
  { kind: "create", href: "/admin/works/experience/new", label: "New experience", keywords: "job role work history cv", permission: "editCollections" },
  { kind: "create", href: "/admin/works/services/create", label: "New service group", keywords: "offer", permission: "editCollections" },
  { kind: "create", href: "/admin/works/skills/create", label: "New skill group", keywords: "stack tech", permission: "editCollections" },
  { kind: "create", href: "/admin/chatbot/training/new", label: "New training entry", keywords: "chatbot answer faq", permission: "manageChatbotTraining" },
  { kind: "page", href: "/admin/works/projects", label: "Projects", keywords: "works portfolio", permission: "editCollections" },
  { kind: "page", href: "/admin/works/experience", label: "Experience", keywords: "works jobs cv", permission: "editCollections" },
  { kind: "page", href: "/admin/works/services", label: "Services", keywords: "works offer", permission: "editCollections" },
  { kind: "page", href: "/admin/works/skills", label: "Skills", keywords: "works stack", permission: "editCollections" },
  { kind: "page", href: "/admin/chatbot/conversations", label: "Chat conversations", keywords: "chatbot history transcripts", permission: "viewChatHistory" },
  { kind: "page", href: "/admin/chatbot/knowledge", label: "Chatbot Knowledge", keywords: "training sources what the chatbot knows blocked", permission: "manageChatbotTraining" },
  { kind: "page", href: "/admin/chatbot/training", label: "Chatbot training", keywords: "answers faq", permission: "manageChatbotTraining" },
  { kind: "page", href: "/admin/chatbot/improvements", label: "Chatbot improvements", keywords: "draft answers approve", permission: "manageChatbotTraining" },
  { kind: "page", href: "/admin/chatbot/playground", label: "Chatbot playground", keywords: "try test questions attack", permission: "manageChatbot" },
];

/** The palette commands a user holding these permissions may run. */
export function commandsFor(granted: Iterable<Permission>): AdminCommand[] {
  const allowed = new Set<Permission>(granted);
  return ADMIN_COMMANDS.filter((command) => allows(command.permission, allowed));
}

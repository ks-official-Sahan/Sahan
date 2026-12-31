"use client";

import { useMemo } from "react";

import CommandPalette, { type CommandGroup } from "@/components/common/CommandPalette";

const groupsOf = (menu: NavLink[], action: NavLink): CommandGroup[] => [
  { heading: "Pages", items: menu.map((item) => ({ id: item.href, label: item.label, href: item.href })) },
  {
    heading: "Work with me",
    items: [
      { id: "start", label: action.label, href: action.href, keywords: "hire contact freelance quote" },
      { id: "cv", label: "View CV", href: "/cv", keywords: "resume experience" },
    ],
  },
];

type Listed = { slug?: unknown; title?: unknown; topic?: unknown; tagline?: unknown; category?: unknown };

async function list(url: string, signal: AbortSignal): Promise<Listed[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const body = (await res.json()) as { data?: unknown };
  const data = Array.isArray(body.data) ? body.data : (body.data as { items?: unknown })?.items;
  return Array.isArray(data) ? data : [];
}

// Slugs come from our own API; they are still encoded and length-checked before becoming hrefs.
const toItems = (rows: Listed[], base: string, extra: (row: Listed) => unknown) =>
  rows
    .filter((row): row is Listed & { slug: string; title: string } => typeof row.slug === "string" && typeof row.title === "string" && row.slug.length < 200)
    .map((row) => ({ id: `${base}/${row.slug}`, label: row.title, href: `${base}/${encodeURIComponent(row.slug)}`, keywords: [extra(row)].flat().filter((v) => typeof v === "string").join(" ") }));

/**
 * Posts and projects, fetched once on first open from the cached public
 * content API (first page only: the CDN serves it, no database read).
 * shortcut: newest 50 posts only; page through `nextCursor` if the blog outgrows that.
 */
async function loadContent(signal: AbortSignal): Promise<CommandGroup[]> {
  const [posts, projects] = await Promise.all([
    list("/api/content/v1/posts?limit=50", signal),
    list("/api/content/v1/projects", signal),
  ]);
  return [
    { heading: "Projects", searchOnly: true, items: toItems(projects, "/works", (row) => [row.tagline, row.category]) },
    { heading: "Posts", searchOnly: true, items: toItems(posts, "/updates", (row) => row.topic) },
  ];
}

/** The public site's palette, mounted once by SiteShell. */
export default function SitePalette({ menu, action }: { menu: NavLink[]; action: NavLink }) {
  const groups = useMemo(() => groupsOf(menu, action), [menu, action]);
  return <CommandPalette groups={groups} recentKey="site:palette-recent" placeholder="Search pages, projects and posts…" load={loadContent} />;
}

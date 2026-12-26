import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DEFAULT_GRANTS, PERMISSIONS, type Permission } from "../auth/permissions";
import { AI_ACTIVITY, AI_HOME, isActive } from "./active";
import { ADMIN_COMMANDS, ADMIN_NAV, ADMIN_NAV_GROUPS, commandsFor, navFor } from "./nav";

const linksFor = (granted: readonly Permission[]) =>
  navFor(granted).flatMap((section) => section.items.map((item) => item.href));

test("nav links are unique, sit under /admin and use a known group", () => {
  const groupIds = new Set<string>(ADMIN_NAV_GROUPS.map((group) => group.id));
  const hrefs = ADMIN_NAV.map((item) => item.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const item of ADMIN_NAV) {
    assert.ok(item.href === "/admin" || item.href.startsWith("/admin/"), item.href);
    assert.ok(groupIds.has(item.group), `${item.href} has unknown group ${item.group}`);
  }
});

test("every link asks for a catalogue permission or for none", () => {
  const known = new Set<string>(PERMISSIONS);
  for (const item of ADMIN_NAV) {
    const needed = item.permission === null ? [] : typeof item.permission === "string" ? [item.permission] : item.permission;
    assert.ok(needed.every((permission) => known.has(permission)), item.href);
  }
});

test("a user with every permission sees every link, in declared order", () => {
  assert.deepEqual(
    linksFor(PERMISSIONS),
    ADMIN_NAV.map((item) => item.href)
  );
});

test("EDITOR defaults see the content links, the Topic queue and the account page only", () => {
  assert.deepEqual(linksFor(DEFAULT_GRANTS.EDITOR), [
    "/admin",
    "/admin/content",
    "/admin/works",
    "/admin/blog",
    "/admin/media",
    "/admin/ai/topics",
    "/admin/account",
  ]);
});

test("MANAGER defaults see everything except roles and settings", () => {
  const links = linksFor(DEFAULT_GRANTS.MANAGER);
  assert.ok(!links.includes("/admin/roles"));
  assert.ok(!links.includes("/admin/settings"));
  assert.ok(links.includes("/admin/users"));
  assert.ok(links.includes("/admin/audit"));
});

test("with no permissions only the account link remains and empty sections are dropped", () => {
  const sections = navFor([]);
  assert.deepEqual(
    sections.map((section) => section.id),
    ["account"]
  );
  assert.deepEqual(
    sections[0].items.map((item) => item.href),
    ["/admin/account"]
  );
});

test("isActive: the dashboard matches only itself, sections match nested paths", () => {
  assert.equal(isActive("/admin", "/admin"), true);
  assert.equal(isActive("/admin/users", "/admin"), false);
  assert.equal(isActive("/admin/users", "/admin/users"), true);
  assert.equal(isActive("/admin/users/42", "/admin/users"), true);
  assert.equal(isActive("/admin/users-archive", "/admin/users"), false);
});

test("the AI overview is marked only on its own page, not on the AI sub-pages", () => {
  assert.equal(AI_HOME, "/admin/ai");
  assert.equal(isActive("/admin/ai", AI_HOME), true);
  assert.equal(isActive("/admin/ai/providers", AI_HOME), false);
  assert.equal(isActive("/admin/chatbot", AI_HOME), false);
});

test("AI group: after Audience; a manager sees Blog writer, Topics and Chatbot in it; an editor sees only Topics", () => {
  const ids = navFor(PERMISSIONS).map((section) => section.id);
  assert.equal(ids[ids.indexOf("audience") + 1], "ai");
  const manager = navFor(DEFAULT_GRANTS.MANAGER).find((section) => section.id === "ai");
  assert.deepEqual(manager?.items.map((item) => item.href), ["/admin/ai/blog", "/admin/ai/topics", "/admin/chatbot"]);
  assert.deepEqual(navFor(DEFAULT_GRANTS.EDITOR).find((section) => section.id === "ai")?.items.map((item) => item.href), ["/admin/ai/topics"]);
});

test("AI group: Providers, Chains, Activity and History follow Overview, need viewAi, and a manager does not see it", () => {
  const ai = navFor(PERMISSIONS).find((section) => section.id === "ai");
  assert.deepEqual(ai?.items.map((item) => item.href), ["/admin/ai", "/admin/ai/providers", "/admin/ai/chains", "/admin/ai/activity", "/admin/ai/history", "/admin/ai/blog", "/admin/ai/topics", "/admin/chatbot"]);
  assert.equal(navFor(DEFAULT_GRANTS.MANAGER).find((section) => section.id === "ai")?.items.some((item) => item.href === AI_ACTIVITY), false);
});

test("Blog writer shows to the AI managers, settings holders and blog publishers, not to anyone else", () => {
  const blogWriter = (granted: readonly Permission[]) => linksFor(granted).includes("/admin/ai/blog");
  assert.equal(blogWriter(["manageAi"]), true);
  assert.equal(blogWriter(["manageSettings"]), true);
  assert.equal(blogWriter(["viewAi"]), false);
  assert.equal(blogWriter(["publishBlog"]), true);
  assert.equal(blogWriter(DEFAULT_GRANTS.EDITOR), false);
});

test("Topics needs the AI helper and blog editing permissions, both", () => {
  const topics = (granted: readonly Permission[]) => linksFor(granted).includes("/admin/ai/topics");
  assert.equal(topics(["generateAI", "editBlog"]), true);
  assert.equal(topics(["generateAI"]), false);
  assert.equal(topics(["editBlog"]), false);
});

test("each palette command asks for the same permission its page enforces", () => {
  // Palette ids are hrefs: a command repeating a sidebar page would show twice and collide.
  const hrefs = [...ADMIN_COMMANDS, ...ADMIN_NAV].map((item) => item.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const command of ADMIN_COMMANDS) {
    const page = readFileSync(`app/admin/(panel)${command.href.slice("/admin".length)}/page.tsx`, "utf8");
    const gate = page.match(/requirePermission\("([^"]+)"\)/)?.[1];
    assert.equal(gate, command.permission, command.href);
  }
});

test("palette commands follow the user's permissions", () => {
  const editor = commandsFor(["editBlog"]).map((command) => command.href);
  assert.deepEqual(editor, ["/admin/blog/new"]);
  assert.deepEqual(commandsFor([]), []);
});

test("keyboard shortcuts are unique two-key sequences", () => {
  const shortcuts = [...ADMIN_NAV, ...ADMIN_COMMANDS].flatMap((item) => (item.shortcut ? [item.shortcut] : []));
  assert.equal(new Set(shortcuts).size, shortcuts.length);
  for (const shortcut of shortcuts) assert.match(shortcut, /^[a-z] [a-z,]$/, shortcut);
});

test("sub-pages follow permissions; a lone visible sub-page drops the sub-list", () => {
  const item = (granted: readonly Permission[], href: string) =>
    navFor(granted)
      .flatMap((section) => section.items)
      .find((entry) => entry.href === href);
  const known = new Set<string>(PERMISSIONS);
  for (const entry of ADMIN_NAV) {
    for (const child of entry.children ?? []) {
      assert.ok(child.href === entry.href || child.href.startsWith(`${entry.href}/`), child.href);
      assert.ok(known.has(child.permission), child.href);
    }
    // Media's own address opens the Library until it has an Overview (#205).
    if (entry.children && entry.href !== "/admin/media") assert.equal(entry.children[0].href, entry.href, `${entry.href} lists its own page first`);
  }
  assert.deepEqual(
    item(PERMISSIONS, "/admin/chatbot")?.children?.map((child) => child.label),
    ["Overview", "Conversations", "Knowledge", "Training", "Improvements", "Settings", "Playground"]
  );
  // Chat history without training rights: Overview and Conversations only.
  assert.deepEqual(
    item(["viewChatHistory"], "/admin/chatbot")?.children?.map((child) => child.label),
    ["Overview", "Conversations"]
  );
  assert.equal(item(PERMISSIONS, "/admin/works")?.children?.length, 5);
  // A lone sub-page at another address is still listed.
  assert.deepEqual(item(["viewMedia"], "/admin/media")?.children, [{ href: "/admin/media/library", label: "Library", permission: "viewMedia" }]);
});

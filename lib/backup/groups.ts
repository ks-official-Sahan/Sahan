// What an admin restore can choose between: tables bundled into groups a
// person recognises. Pure, so the restore panel and the server share it; the
// server re-expands every selection itself and never trusts table names from
// the browser.

export const RESTORE_GROUPS = [
  { key: "settings", label: "Site settings", tables: ["settings"] },
  { key: "content", label: "Page content", tables: ["content_blocks"] },
  { key: "work", label: "Work", tables: ["projects", "experiences", "service_groups", "services", "skill_groups", "skills"] },
  { key: "blog", label: "Blog", tables: ["posts", "post_revisions", "post_slug_redirects", "blog_topics", "blog_topic_starts", "blog_writing_sessions", "blog_writing_sections"] },
  { key: "media", label: "Media", tables: ["media_assets", "media_usages", "media_accounts", "media_upload_chains", "media_moves", "media_move_items"] },
  { key: "leads", label: "Leads", tables: ["inquiries", "inquiry_email_events"] },
  { key: "emails", label: "Email log", tables: ["email_deliveries", "email_delivery_events"] },
  { key: "chatbot", label: "Chatbot", tables: ["chat_sessions", "chat_messages", "chat_training_entries", "knowledge_parts", "training_sources", "draft_answers", "chat_test_questions", "chat_daily_counts"] },
  { key: "feedback", label: "Feedback", tables: ["feedback", "feedback_invites"] },
  { key: "trash", label: "Trash", tables: ["trash_items"] },
  { key: "apiClients", label: "API clients", tables: ["api_clients", "api_client_usage"] },
  { key: "webhooks", label: "Webhooks", tables: ["webhook_endpoints", "webhook_deliveries"] },
  { key: "monitoring", label: "Monitoring", tables: ["monitor_products", "monitors", "monitor_checks", "monitor_incidents"] },
  // ai_strict_counters is not listed: a restore must never lower a strict limit's counter, so it is always kept (admin-restore.ts PRESERVED_TABLES).
  { key: "aiSetup", label: "AI setup", tables: ["ai_config_versions", "ai_credentials", "ai_provider_state", "ai_provider_incidents", "ai_requests", "ai_usage_daily", "health_state"] },
] as const;

/** Tables no group names (a table added after this list) restore together under this key. */
export const OTHER_GROUP = "other";

export type RestoreGroupKey = (typeof RESTORE_GROUPS)[number]["key"] | typeof OTHER_GROUP;

const GROUP_OF = new Map<string, RestoreGroupKey>(RESTORE_GROUPS.flatMap((group) => group.tables.map((table) => [table, group.key] as const)));
const KEYS = new Set<string>([...RESTORE_GROUPS.map((group) => group.key), OTHER_GROUP]);

export const isGroupKey = (value: string): value is RestoreGroupKey => KEYS.has(value);
export const groupOf = (table: string): RestoreGroupKey => GROUP_OF.get(table) ?? OTHER_GROUP;
export const groupLabel = (key: RestoreGroupKey) => RESTORE_GROUPS.find((group) => group.key === key)?.label ?? "Everything else";

/**
 * For each group, the groups that must come with it. Replacing a table
 * deletes its rows, and the database cascades that to every child table,
 * so a child's group is pulled in with its parent's. Preserved tables
 * (accounts, audit log) are never groups and are left out.
 */
export function groupDependencies(foreignKeys: readonly (readonly [string, string])[], preserved: ReadonlySet<string>): Record<string, RestoreGroupKey[]> {
  const needs: Record<string, Set<RestoreGroupKey>> = {};
  for (const [child, parent] of foreignKeys) {
    if (preserved.has(child) || preserved.has(parent)) continue;
    const from = groupOf(parent);
    const to = groupOf(child);
    if (from !== to) (needs[from] ??= new Set()).add(to);
  }
  return Object.fromEntries(Object.entries(needs).map(([key, set]) => [key, [...set].sort()]));
}

/** The selection plus every group it pulls in, sorted so it signs and compares the same everywhere. */
export function closeGroups(selected: Iterable<RestoreGroupKey>, needs: Record<string, readonly RestoreGroupKey[]>): RestoreGroupKey[] {
  const out = new Set<RestoreGroupKey>();
  const stack = [...selected];
  while (stack.length > 0) {
    const key = stack.pop()!;
    if (out.has(key)) continue;
    out.add(key);
    stack.push(...(needs[key] ?? []));
  }
  return [...out].sort();
}

/** Accepts "a,b" from a form; unknown keys fail the whole value rather than being dropped. */
export function parseGroupList(value: string): RestoreGroupKey[] | null {
  const keys = value.split(",").map((key) => key.trim()).filter(Boolean);
  if (keys.length === 0 || !keys.every(isGroupKey)) return null;
  return [...new Set(keys as RestoreGroupKey[])].sort();
}

/** Tables a restore of `groups` leaves untouched: the always-preserved ones plus every table outside the chosen groups. */
export function tablesToKeep(tables: readonly string[], groups: readonly RestoreGroupKey[], preserved: ReadonlySet<string>): string[] {
  const chosen = new Set<string>(groups);
  return [...new Set([...preserved, ...tables.filter((name) => !chosen.has(groupOf(name)))])];
}

/**
 * Groups this backup cannot restore, with the tables in the way: a table it would restore is gone from
 * the live schema, or a newer live table references it (TRUNCATE ... CASCADE would empty that table, so
 * the restore refuses). Checked before the code is sent, not after the safety backup.
 */
export function blockedGroups(
  backupTables: readonly string[],
  liveTables: ReadonlySet<string>,
  foreignKeys: readonly (readonly [string, string])[],
  preserved: ReadonlySet<string>
): Record<string, string[]> {
  const inBackup = new Set(backupTables);
  const blocked: Record<string, Set<string>> = {};
  const add = (table: string, reason: string) => (blocked[groupOf(table)] ??= new Set()).add(reason);
  for (const table of backupTables) if (!preserved.has(table) && !liveTables.has(table)) add(table, table);
  for (const [child, parent] of foreignKeys) {
    if (inBackup.has(parent) && !preserved.has(parent) && !inBackup.has(child) && !preserved.has(child)) add(parent, child);
  }
  return Object.fromEntries(Object.entries(blocked).map(([key, set]) => [key, [...set].sort()]));
}

/** Blocked groups `selected` would touch once closed over `needs`. */
export function blockersOf(selected: Iterable<RestoreGroupKey>, needs: Record<string, readonly RestoreGroupKey[]>, blocked: Record<string, readonly string[]>): string[] {
  return [...new Set(closeGroups(selected, needs).flatMap((key) => blocked[key] ?? []))].sort();
}

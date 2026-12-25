import "server-only";

import { randomBytes } from "node:crypto";

import { audit } from "@/lib/admin/audit";
import { AI_USES_KEY } from "@/lib/chatbot/improve/switches";
import { PRIVACY_KEY } from "@/lib/chatbot/privacy";
import { log } from "@/lib/log";

import type { BackupConfig } from "./config";
import { type Manifest, RESTORE_MARKER_FILE } from "./format";
import { blockedGroups, blockersOf, closeGroups, groupDependencies, groupOf, type RestoreGroupKey, tablesToKeep } from "./groups";
import { prismaBackupDb, withHooks } from "./prisma-db";
import { loadBackup, restoreBackup, type RestoreResult } from "./restore";
import { backupLock } from "./run";
import { type Query, qualified, readSchema } from "./sql";
import { objectKey, readManifest, readObject, writeObject } from "./store";

// An admin restore (/admin/backups/[id]), the half that touches data. The
// actions in lib/actions/backups.ts gate it (restoreBackups + a step-up
// code) and take the pre-restore safety backup first, in its own request,
// so each half fits the 60s function limit.

/**
 * Tables a restore never touches: who can sign in and with what, and the
 * audit trail. A restore that rolled these back could lock out the admin
 * running it or erase the history of what happened since.
 */
export const PRESERVED_TABLES = [
  "users",
  "roles",
  "role_permissions",
  "mfa_recovery_codes",
  "webauthn_credentials",
  "audit_logs",
  "user_sessions",
  "mfa_challenges",
  "auth_tokens",
  // Migration history must match the live schema, or the next deploy re-runs migrations.
  "_prisma_migrations",
  // Strict-limit counters: a restore must never lower a counter, so they are never restored (ticket #152).
  "ai_strict_counters",
] as const;
const PRESERVED = new Set<string>(PRESERVED_TABLES);

/**
 * Settings rows kept at their live value through a restore. The first two are
 * mirrored to KV for proxy.ts, so restoring an old value into Postgres alone
 * would split the two; maintenance is set back by the caller afterwards. The
 * chatbot's two are a person's approval: an old backup must not bring back one
 * that was cleared since.
 */
const KEPT_SETTINGS = ["maintenance", "security.ipAllowlist", PRIVACY_KEY, AI_USES_KEY];

/** Reads the kept rows of `settings` ahead of a restore, and puts them back after it. A row that is missing now stays missing. */
export function keepSettings(settings: string) {
  let kept: unknown[] = [];
  return {
    async read(query: Query) {
      kept = (await query<{ row: unknown }>(`SELECT row_to_json(s) AS row FROM ${settings} s WHERE s.key = ANY($1)`, [KEPT_SETTINGS])).map(({ row }) => row);
    },
    async putBack(query: Query) {
      await query(`DELETE FROM ${settings} WHERE key = ANY($1)`, [KEPT_SETTINGS]);
      if (kept.length > 0) await query(`INSERT INTO ${settings} SELECT * FROM json_populate_recordset(NULL::${settings}, $1::json)`, [JSON.stringify(kept)]);
    },
  };
}

/** The maintenance reason a restore sets; a page seeing it after the restore ended knows the switch-back was lost. */
export const RESTORE_MAINTENANCE_REASON = "Restoring a backup. Back in a few minutes.";

/** Above this the restore would not reliably fit one request: use the CLI. */
export const MAX_ADMIN_RESTORE_BYTES = 40 * 1024 * 1024;

export const backupBytes = (manifest: Manifest) => manifest.tables.reduce((sum, table) => sum + table.bytes, 0);

export interface AdminRestoreInput {
  config: BackupConfig;
  backupId: string;
  safetyId: string;
  /** Closed group set (closeGroups) the admin confirmed; every other table keeps its live rows. */
  groups: readonly RestoreGroupKey[];
  actor: { id: string; email: string; name?: string | null };
  /** Milliseconds this request may still spend (download + restore). */
  budgetMs: number;
}

export type AdminRestoreOutcome = { ok: true; result: RestoreResult } | { ok: false; error: string };

export async function restoreFromBackup(input: AdminRestoreInput): Promise<AdminRestoreOutcome> {
  const { config, backupId, safetyId, actor, groups } = input;
  const started = Date.now();
  const token = randomBytes(12).toString("hex");
  // Fails closed: two restores at once would fight over the same rows.
  const locked = await backupLock.acquire(token).catch(() => false);
  if (!locked) return { ok: false, error: "A backup or restore is already running. Try again in a few minutes." };
  try {
    const manifest = await readManifest(config.account, config.prefix, backupId);
    if (!manifest) return { ok: false, error: "That backup is gone or unfinished." };
    if (backupBytes(manifest) > MAX_ADMIN_RESTORE_BYTES) return { ok: false, error: "This backup is too large to restore here. Use the command line restore." };

    const data = await loadBackup(manifest, (name) => readObject(config.account, objectKey(config.prefix, backupId, name)), [config.key, ...config.previousKeys]);
    const settings = keepSettings(qualified(config.schema, "settings"));
    const db = withHooks({
      before: settings.read,
      async after(query, tx, result) {
        await settings.putBack(query);
        const restored = result as RestoreResult;
        await audit(
          {
            action: "backup.restored",
            actor,
            entityType: "Backup",
            entityId: backupId,
            meta: {
              safetyBackup: safetyId,
              groups,
              tables: restored.tables.length,
              detached: restored.detached,
              skipped: restored.skipped,
              verifiedBy: "email_code",
            },
          },
          tx
        );
      },
    });
    const timeoutMs = Math.max(5_000, input.budgetMs - (Date.now() - started));
    const preserve = tablesToKeep(manifest.tables.map((table) => table.name), groups, PRESERVED);
    const result = await restoreBackup(db, manifest, data, { targetSchema: config.schema, mode: "replace", preserve, allowColumnDrift: true, timeoutMs });

    // The restore committed; a missing marker only loses the Undo shortcut, not data.
    const marker = { restoredFrom: backupId, at: new Date().toISOString(), by: actor.email, groups };
    await writeObject(config.account, objectKey(config.prefix, safetyId, RESTORE_MARKER_FILE), Buffer.from(JSON.stringify(marker)), "application/json").catch((error: unknown) =>
      log.warn("restore marker not written", { safetyId, error: String(error) })
    );
    return { ok: true, result };
  } catch (error) {
    log.error("restore failed", { backupId, error: String(error) });
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await backupLock.release(token).catch((error: unknown) => log.warn("restore lock release failed; it expires by itself", { error: String(error) }));
  }
}

export interface RestorePreviewGroup {
  key: RestoreGroupKey;
  tables: { name: string; backupRows: number; /** null: the live database has no such table. */ liveRows: number | null }[];
}

export interface RestorePreview {
  /** Tables and rows that passed every seal, checksum and row count. */
  verified: { tables: number; rows: number };
  groups: RestorePreviewGroup[];
  /** Group to the groups restoring it pulls in (closeGroups input). */
  needs: Record<string, RestoreGroupKey[]>;
  /** Group to the tables that stop it restoring from this backup (missing live, or newer and dependent). */
  blocked: Record<string, string[]>;
  /** "table.column" in the backup that the live schema no longer has; their values are dropped. */
  droppedColumns: string[];
}

/**
 * Step one of a restore: verify the whole backup, then compare it with the
 * live database (row counts, columns, foreign keys) without writing anything.
 */
export async function previewRestore(config: BackupConfig, backupId: string): Promise<{ ok: true; preview: RestorePreview } | { ok: false; error: string }> {
  const manifest = await readManifest(config.account, config.prefix, backupId);
  if (!manifest) return { ok: false, error: "That backup is gone or unfinished." };
  try {
    const data = await loadBackup(manifest, (name) => readObject(config.account, objectKey(config.prefix, backupId, name)), [config.key, ...config.previousKeys]);
    const offered = manifest.tables.filter((table) => !PRESERVED.has(table.name));
    const { live, foreignKeys, columns } = await prismaBackupDb.transaction(
      async (query) => {
        const schema = await readSchema(query, config.schema);
        const present = offered.filter((table) => schema.tables.has(table.name));
        // One round trip for every count, not one query per table.
        const counts =
          present.length === 0
            ? []
            : await query<{ t: string; n: number }>(present.map((table, index) => `SELECT $${index + 1}::text AS t, count(*)::int AS n FROM ${qualified(config.schema, table.name)}`).join(" UNION ALL "), present.map((table) => table.name));
        return { live: new Map(counts.map(({ t, n }) => [t, n])), foreignKeys: schema.foreignKeys, columns: schema.tables };
      },
      { snapshot: true, timeoutMs: 20_000 }
    );
    const byGroup = new Map<RestoreGroupKey, RestorePreviewGroup>();
    const droppedColumns: string[] = [];
    for (const table of offered) {
      const key = groupOf(table.name);
      const group = byGroup.get(key) ?? { key, tables: [] };
      group.tables.push({ name: table.name, backupRows: table.rows, liveRows: live.get(table.name) ?? null });
      byGroup.set(key, group);
      const liveColumns = columns.get(table.name);
      if (liveColumns) for (const [column] of table.columns) if (!liveColumns.some((each) => each.name === column)) droppedColumns.push(`${table.name}.${column}`);
    }
    return {
      ok: true,
      preview: {
        verified: { tables: data.size, rows: [...data.values()].reduce((sum, lines) => sum + lines.length, 0) },
        groups: [...byGroup.values()],
        needs: groupDependencies(foreignKeys, PRESERVED),
        blocked: blockedGroups(manifest.tables.map((table) => table.name), new Set(columns.keys()), foreignKeys, PRESERVED),
        droppedColumns,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Against the live schema: what restoring `selected` from these tables really replaces, and what blocks it. */
export async function planAgainstLiveSchema(
  config: BackupConfig,
  selected: readonly RestoreGroupKey[],
  backupTables: readonly string[]
): Promise<{ groups: RestoreGroupKey[]; blockers: string[] }> {
  const schema = await prismaBackupDb.transaction((query) => readSchema(query, config.schema), { snapshot: true, timeoutMs: 10_000 });
  const needs = groupDependencies(schema.foreignKeys, PRESERVED);
  return {
    groups: closeGroups(selected, needs),
    blockers: blockersOf(selected, needs, blockedGroups(backupTables, new Set(schema.tables.keys()), schema.foreignKeys, PRESERVED)),
  };
}

/** Downloads every object and checks seals, checksums and row counts; writes nothing. */
export async function verifyStoredBackup(config: BackupConfig, backupId: string): Promise<{ ok: true; tables: number; rows: number } | { ok: false; error: string }> {
  const manifest = await readManifest(config.account, config.prefix, backupId);
  if (!manifest) return { ok: false, error: "That backup is gone or unfinished." };
  try {
    const data = await loadBackup(manifest, (name) => readObject(config.account, objectKey(config.prefix, backupId, name)), [config.key, ...config.previousKeys]);
    return { ok: true, tables: data.size, rows: [...data.values()].reduce((sum, lines) => sum + lines.length, 0) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}


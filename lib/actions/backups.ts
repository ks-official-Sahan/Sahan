"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { authorizeAction } from "@/lib/actions/guard";
import type { ActionState } from "@/lib/actions/state";
import { done, fail } from "@/lib/actions/state";
import { auditSafe } from "@/lib/admin/audit";
import { AUTH_SECRET } from "@/lib/auth/kit";
import { consumeChallenge, issueChallenge, verifyChallenge } from "@/lib/auth/mfa";
import { CODE_FAILURES, MFA_TTL_MINUTES, normalizeCode, readStepUp, signStepUp } from "@/lib/auth/mfa-rules";
import {
  backupBytes,
  MAX_ADMIN_RESTORE_BYTES,
  planAgainstLiveSchema,
  previewRestore,
  RESTORE_MAINTENANCE_REASON,
  type RestorePreview,
  restoreFromBackup,
  verifyStoredBackup,
} from "@/lib/backup/admin-restore";
import { isBackupId } from "@/lib/backup/format";
import { parseGroupList, type RestoreGroupKey } from "@/lib/backup/groups";
import { currentBackupConfig, NOT_CONFIGURED, runBackup } from "@/lib/backup/run";
import { readManifest } from "@/lib/backup/store";
import { invalidate } from "@/lib/cache/invalidate";
import { forCacheClear } from "@/lib/cache/plan";
import { kv } from "@/lib/cache/redis";
import { knowledgeRebuildJob } from "@/lib/chatbot/knowledge/job";
import { log } from "@/lib/log";
import { getSetting, updateSetting } from "@/lib/settings/service";

// "Back up now" on /admin/backups. Gate: manageBackups, split out of
// manageSettings. A backup changes no rows, so its audit row is
// written on its own (there is no mutation transaction to share), and a
// failed audit write never hides the backup's own outcome.

const BACKUPS_PATH = "/admin/backups";

export async function runBackupAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageBackups");
  if (!auth.ok) return fail(auth.error);

  const status = await runBackup("manual");
  // Nothing was attempted (the button is disabled in that state anyway): no audit row.
  if (!status.ok && status.error?.startsWith(NOT_CONFIGURED)) return fail(status.error);
  await auditSafe({
    action: status.ok ? "backup.created" : "backup.failed",
    actor: auth.user,
    entityType: "Backup",
    entityId: status.id ?? null,
    after: status.ok ? { tables: status.tables, rows: status.rows, bytes: status.bytes, pruned: status.pruned } : { error: status.error },
  });
  revalidatePath(BACKUPS_PATH);
  if (!status.ok) return fail(status.error ?? "The backup failed.");
  return done(`Backup ${status.id} saved: ${status.tables} tables, ${status.rows} rows.`);
}

// Restore (/admin/backups/[id]). Gate: restoreBackups (developers and super
// admins only). Four requests, each inside the 60s function limit:
//   0. previewRestoreAction: verifies the whole backup and compares it with
//      the live database. Writes nothing.
//   1. requestRestoreAction: the chosen groups must equal their live
//      foreign-key closure and the typed date must match; a step-up code is
//      emailed, bound to this backup and these groups by a signed ticket.
//   2. confirmRestoreAction: the code is checked and spent, and a
//      pre-restore safety backup is taken. Returns a run ticket.
//   3. runRestoreAction: maintenance on, restore, purge caches, and always
//      put maintenance back exactly as it was.
// Tickets are signed for this user, so a step cannot be replayed or have its
// backup or groups swapped.

const RUN_TICKET_MS = 2 * 60 * 1000;
/** Outlives the run ticket, so an expired ticket can still put maintenance back. */
const RUN_STATE_SECONDS = 10 * 60;
const runKey = (safetyId: string) => `backup:restore-run:${safetyId}`;
/** Request budget for downloading and restoring: under the 60s limit with room to answer. */
const RESTORE_BUDGET_MS = 45_000;

const requestStep = (backupId: string, groups: readonly RestoreGroupKey[]) => `restore:${backupId}:${groups.join(",")}`;
// `wasOn` rides in the signed ticket, so a lost kv entry never turns "maintenance was off" into "leave it on".
const runStep = (backupId: string, groups: readonly RestoreGroupKey[], expires: number, wasOn: boolean) =>
  `restore-run:${backupId}:${groups.join(",")}:${expires}:${wasOn ? 1 : 0}`;

function parseStep(action: string): { backupId: string; groups: RestoreGroupKey[] } | null {
  const match = /^restore:([^:]+):([^:]+)$/.exec(action);
  const groups = match ? parseGroupList(match[2]) : null;
  return match && groups && isBackupId(match[1]) ? { backupId: match[1], groups } : null;
}

function parseRun(action: string): { backupId: string; groups: RestoreGroupKey[]; expires: number; wasOn: boolean } | null {
  const match = /^restore-run:([^:]+):([^:]+):(\d+):([01])$/.exec(action);
  const groups = match ? parseGroupList(match[2]) : null;
  return match && groups && isBackupId(match[1]) ? { backupId: match[1], groups, expires: Number(match[3]), wasOn: match[4] === "1" } : null;
}

function configured() {
  const resolved = currentBackupConfig();
  return resolved.ok ? resolved.config : null;
}

export async function verifyBackupAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageBackups");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("backupId") ?? "");
  const config = configured();
  if (!config || !isBackupId(id)) return fail(config ? "That is not a backup." : NOT_CONFIGURED);
  const checked = await verifyStoredBackup(config, id);
  await auditSafe({ action: checked.ok ? "backup.verified" : "backup.verify_failed", actor: auth.user, entityType: "Backup", entityId: id, meta: checked.ok ? { tables: checked.tables, rows: checked.rows } : { error: checked.error } });
  if (!checked.ok) return fail(`Verify failed: ${checked.error}`);
  return done(`Verified: ${checked.tables} tables, ${checked.rows.toLocaleString("en")} rows. Every seal and checksum matches.`);
}

export async function previewRestoreAction(backupId: string): Promise<{ ok: true; preview: RestorePreview } | { ok: false; error: string }> {
  const auth = await authorizeAction("restoreBackups");
  if (!auth.ok) return { ok: false, error: auth.error };
  const config = configured();
  if (!config) return { ok: false, error: NOT_CONFIGURED };
  if (!isBackupId(backupId)) return { ok: false, error: "That is not a backup." };
  const manifest = await readManifest(config.account, config.prefix, backupId);
  if (!manifest) return { ok: false, error: "That backup is gone or unfinished." };
  if (backupBytes(manifest) > MAX_ADMIN_RESTORE_BYTES) return { ok: false, error: "This backup is too large to restore here. Use the command line restore." };
  const result = await previewRestore(config, backupId);
  if (!result.ok) log.warn("restore preview failed", { backupId, actor: auth.user.id, error: result.error });
  return result.ok ? result : { ok: false, error: `This backup did not verify: ${result.error}` };
}

export async function requestRestoreAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("restoreBackups");
  if (!auth.ok) return fail(auth.error);
  const { user } = auth;
  const id = String(formData.get("backupId") ?? "");
  const config = configured();
  if (!config) return fail(NOT_CONFIGURED);
  const groups = parseGroupList(String(formData.get("groups") ?? ""));
  if (!groups) return fail("Choose what to restore.");
  const manifest = isBackupId(id) ? await readManifest(config.account, config.prefix, id) : null;
  if (!manifest) return fail("That backup is gone or unfinished.");
  if (backupBytes(manifest) > MAX_ADMIN_RESTORE_BYTES) return fail("This backup is too large to restore here. Use the command line restore.");
  // The browser sends the closed set it showed; a mismatch means the schema moved since the preview.
  const plan = await planAgainstLiveSchema(config, groups, manifest.tables.map((table) => table.name));
  if (plan.groups.join(",") !== groups.join(",")) return fail("The database changed since this backup was verified. Verify it again.");
  if (plan.blockers.length > 0) return fail(`This backup can't restore those parts: ${plan.blockers.join(", ")} would be emptied or is missing. Untick them.`);
  const expected = manifest.createdAt.slice(0, 10);
  if (String(formData.get("confirmDate") ?? "").trim() !== expected) {
    return fail("Type the backup's date to confirm.", { confirmDate: `Type ${expected} exactly.` });
  }

  const issued = await issueChallenge({ userId: user.id, email: user.email, name: user.name, purpose: "STEP_UP" });
  if (!issued.ok) {
    return fail(
      issued.error === "limited"
        ? "Too many codes asked for. Wait a few minutes."
        : issued.error === "locked"
          ? "Too many wrong codes. Wait a few minutes."
          : "The code could not be emailed. Check the email settings."
    );
  }
  const ticket = signStepUp(AUTH_SECRET, user.id, { challengeId: issued.challengeId, action: requestStep(id, groups) });
  return done(`A code was sent to ${user.email}. It works for ${MFA_TTL_MINUTES} minutes.`, { challengeId: ticket });
}

export async function confirmRestoreAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("restoreBackups");
  if (!auth.ok) return fail(auth.error);
  const { user } = auth;
  const step = readStepUp(AUTH_SECRET, user.id, formData.get("challengeId"));
  const parsed = step ? parseStep(step.action) : null;
  if (!step || !parsed) return fail("Ask for a new code.");
  const code = normalizeCode(String(formData.get("code") ?? ""));
  if (!code) return fail("Enter the 6 digit code.", { code: "Enter the 6 digit code." });
  const verified = await verifyChallenge({ challengeId: step.challengeId, userId: user.id, email: user.email, purpose: "STEP_UP", code });
  if (!verified.ok) return fail(CODE_FAILURES[verified.reason], { code: CODE_FAILURES[verified.reason] });
  if (!(await consumeChallenge({ challengeId: step.challengeId, userId: user.id, purpose: "STEP_UP" }))) return fail(CODE_FAILURES.expired);

  // Maintenance goes on before the safety backup, so no public write lands
  // between the safety copy and the restore and is lost by both.
  const before = await getSetting("maintenance");
  const putBack = () =>
    before.enabled ? Promise.resolve() : updateSetting("maintenance", before, user).catch((error: unknown) => log.error("maintenance left on after a restore", { backupId: parsed.backupId, error: String(error) }));
  if (!before.enabled) await updateSetting("maintenance", { ...before, enabled: true, reason: RESTORE_MAINTENANCE_REASON }, user);
  const safety = await runBackup("pre-restore", { timeoutMs: 45_000 });
  if (!safety.ok || !safety.id) {
    await putBack();
    await auditSafe({ action: "backup.restore_failed", actor: user, entityType: "Backup", entityId: parsed.backupId, meta: { stage: "safety backup", groups: parsed.groups, error: safety.error } });
    return fail(`Nothing was restored: the safety backup failed (${safety.error ?? "unknown error"}).`);
  }
  // The run request puts this back; the ticket carries only ids, so the original value waits here.
  await kv.set(runKey(safety.id), before, { ttlSeconds: RUN_STATE_SECONDS });
  const ticket = signStepUp(AUTH_SECRET, user.id, { challengeId: safety.id, action: runStep(parsed.backupId, parsed.groups, Date.now() + RUN_TICKET_MS, before.enabled) });
  return done("Safety backup taken. Restoring now...", { challengeId: ticket });
}

export async function runRestoreAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("restoreBackups");
  if (!auth.ok) return fail(auth.error);
  const { user } = auth;
  const step = readStepUp(AUTH_SECRET, user.id, formData.get("ticket"));
  const run = step ? parseRun(step.action) : null;
  if (!step || !run || !isBackupId(step.challengeId)) return fail("Start the restore again.");
  // One run per ticket: a replay would restore again over edits made since.
  if (!(await kv.set(`${runKey(step.challengeId)}:claimed`, 1, { nx: true, ttlSeconds: RUN_STATE_SECONDS }))) return fail("This restore already ran. Start again to restore once more.");
  // kv keeps the original reason; without it, switch off with the current settings.
  const before = run.wasOn
    ? { enabled: true, reason: "" } // was already on: putBack leaves it alone
    : ((await kv.get<Awaited<ReturnType<typeof getSetting<"maintenance">>>>(runKey(step.challengeId))) ?? { ...(await getSetting("maintenance")), enabled: false });
  const putBack = () =>
    before.enabled ? Promise.resolve() : updateSetting("maintenance", before, user).catch((error: unknown) => log.error("maintenance left on after a restore", { backupId: run.backupId, error: String(error) }));
  const config = configured();
  if (Date.now() > run.expires || !config) {
    await putBack();
    return fail(config ? "The restore ticket expired. Nothing was restored." : NOT_CONFIGURED);
  }

  let outcome: Awaited<ReturnType<typeof restoreFromBackup>>;
  try {
    outcome = await restoreFromBackup({ config, backupId: run.backupId, safetyId: step.challengeId, groups: run.groups, actor: user, budgetMs: RESTORE_BUDGET_MS });
  } finally {
    // Exactly as it was, reason included, restored or not.
    await putBack();
  }
  if (!outcome.ok) {
    await auditSafe({ action: "backup.restore_failed", actor: user, entityType: "Backup", entityId: run.backupId, meta: { stage: "restore", groups: run.groups, safetyBackup: step.challengeId, error: outcome.error } });
    return fail(`Nothing was restored: ${outcome.error}`);
  }
  await invalidate(forCacheClear());
  // The restored rows may be older than the Knowledge, or the other way round.
  after(() => knowledgeRebuildJob());
  revalidatePath("/admin", "layout");
  const skipped = outcome.result.skipped.reduce((sum, each) => sum + each.rows, 0);
  return done(`Restored ${outcome.result.tables.length} tables. The pre-restore backup can undo this for 30 days.${skipped ? ` ${skipped} rows were left out because the user they belonged to no longer exists.` : ""}`);
}

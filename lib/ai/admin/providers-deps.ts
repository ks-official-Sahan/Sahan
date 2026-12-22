import "server-only";

import type { AuditEvent } from "@sahan-sac/auth-kit";

import { audit } from "@/lib/admin/audit";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { UniqueViolation } from "@/lib/data/errors";

import type { ProviderSwitchDeps, SaveRow } from "./providers";

// The real dependencies of the provider switch (lib/ai/admin/providers.ts) and of
// the restore (history-deps.ts). The version row and its audit row commit together,
// in one transaction.

export type VersionRow = Pick<SaveRow, "version" | "config" | "summary" | "actor" | "event"> & { reason: "save" | "restore" | "defaults" };

/** The newest saved version, or null before the first save. */
export async function readLatestVersion() {
  const row = await repos.aiConfig.latest();
  return row ? { version: row.version, config: row.config } : null;
}

export async function saveVersion(row: VersionRow): Promise<{ ok: true } | { ok: false; error: "taken" }> {
  try {
    await withTx(async (tx) => {
      await tx.aiConfig.insert({
        version: row.version,
        config: row.config,
        summary: row.summary,
        reason: row.reason,
        authorId: row.actor.id,
        authorEmail: row.actor.email,
        authorRole: row.actor.role,
      });
      await audit(row.event as AuditEvent, tx);
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof UniqueViolation) return { ok: false, error: "taken" };
    throw error;
  }
}

export const providerSwitchDeps: ProviderSwitchDeps = {
  requireStepUp: (actor) => requireStepUp(actor),
  read: readLatestVersion,
  save: (row) => saveVersion({ ...row, reason: "save" }),
};

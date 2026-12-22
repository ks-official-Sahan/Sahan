import "server-only";

import type { AuditEvent } from "@sahan-sac/auth-kit";

import { audit } from "@/lib/admin/audit";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { UniqueViolation } from "@/lib/data/errors";

import { chainSaveDeps } from "./chains-deps";
import type { RestoreDeps, RestoreRow } from "./history";

// The real dependencies of the restore (lib/ai/admin/history.ts). The version row and its audit
// row commit together, in one transaction, as the other configuration saves do.

export const restoreDeps: RestoreDeps = {
  requireStepUp: (actor) => requireStepUp(actor),
  read: async () => {
    const row = await repos.aiConfig.latest();
    return row ? { version: row.version, config: row.config } : null;
  },
  readVersion: async (version) => {
    const row = await repos.aiConfig.version(version);
    return row ? { version: row.version, config: row.config } : null;
  },
  save: async (row: RestoreRow) => {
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
  },
  resolve: chainSaveDeps.resolve,
};

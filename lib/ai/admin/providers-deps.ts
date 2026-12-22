import "server-only";

import type { AuditEvent } from "@sahan-sac/auth-kit";

import { audit } from "@/lib/admin/audit";
import { requireStepUp } from "@/lib/auth/step-up";
import { repos, withTx } from "@/lib/data";
import { UniqueViolation } from "@/lib/data/errors";

import type { ProviderSwitchDeps } from "./providers";

// The real dependencies of the provider switch (lib/ai/admin/providers.ts). The
// version row and its audit row commit together, in one transaction.

export const providerSwitchDeps: ProviderSwitchDeps = {
  requireStepUp: (actor) => requireStepUp(actor),
  read: async () => {
    const row = await repos.aiConfig.latest();
    return row ? { version: row.version, config: row.config } : null;
  },
  save: async (row) => {
    try {
      await withTx(async (tx) => {
        await tx.aiConfig.insert({
          version: row.version,
          config: row.config,
          summary: row.summary,
          reason: "save",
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
};

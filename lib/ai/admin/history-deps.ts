import "server-only";

import { repos } from "@/lib/data";

import { chainSaveDeps } from "./chains-deps";
import type { RestoreDeps } from "./history";
import { providerSwitchDeps, saveVersion } from "./providers-deps";

// The real dependencies of the restore (lib/ai/admin/history.ts). Reading and saving
// are the provider switch's, so both commit the version and its audit row the same way.

export const restoreDeps: RestoreDeps = {
  requireStepUp: providerSwitchDeps.requireStepUp,
  read: providerSwitchDeps.read,
  readVersion: async (version) => {
    const row = await repos.aiConfig.version(version);
    return row ? { version: row.version, config: row.config } : null;
  },
  save: saveVersion,
  resolve: chainSaveDeps.resolve,
};

import "server-only";

import { authKit } from "@/lib/auth/kit-config";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { readKvSetting, writeKvSetting } from "@/lib/settings/kv";

import { adminHosts, panelHosts } from "./csp-hosts";

/**
 * Writes the proxy's copy of the panel's hosts again, from the database. True
 * when the admin content policy changes: a page that is already open keeps the
 * old policy until it is loaded again. Never throws: "Clear cache" repairs a
 * copy that could not be written (lib/settings/service.ts).
 */
export async function refreshMediaHosts(): Promise<boolean> {
  try {
    const before = await readKvSetting("media.hosts");
    const next = panelHosts(await repos.mediaAccounts.list());
    await writeKvSetting("media.hosts", next);
    return JSON.stringify(adminHosts(authKit.csp, before)) !== JSON.stringify(adminHosts(authKit.csp, next));
  } catch (error) {
    log.warn("the media hosts for the admin content policy could not be stored", { error: error instanceof Error ? error.name : "unknown" });
    return true;
  }
}

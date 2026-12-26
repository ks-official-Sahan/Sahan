import "server-only";

import { repos } from "@/lib/data";

import { accountOptions, type AccountOption } from "./account-options";
import { mediaStorage, usedBytes } from "./storage";

/** The accounts as they are now. A part that cannot be read is left out: ids then stand in for names. */
export async function mediaAccountOptions(): Promise<AccountOption[]> {
  const [panel, { accounts }, used] = await Promise.all([repos.mediaAccounts.list().catch(() => []), mediaStorage(), usedBytes().catch(() => new Map<string, number>())]);
  return accountOptions({ panel, configured: accounts, inFiles: used.keys() });
}

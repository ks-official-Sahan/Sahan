import type { Repos } from "@/lib/data";

import type { MediaAccount } from "./registry";

export class AccountGoneError extends Error {
  constructor() {
    super("The media account was removed");
    this.name = "AccountGoneError";
  }
}

/**
 * First in every transaction that saves a file of `account`: the account
 * cannot be removed until it ends (lib/media/accounts/core.ts counts the files
 * after waiting for this). Throws when it is already gone; this server may
 * still know it from before. An environment account is not removed in the panel.
 */
export async function holdAccount(tx: { mediaAccounts: Pick<Repos["mediaAccounts"], "hold"> }, account: Pick<MediaAccount, "id" | "source">): Promise<void> {
  if (account.source === "panel" && !(await tx.mediaAccounts.hold(account.id))) throw new AccountGoneError();
}

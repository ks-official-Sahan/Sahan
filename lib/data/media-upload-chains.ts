// The Upload chains (table media_upload_chains, spec #198): the ordered Media
// account ids tried for a new file, one row per type of upload. "main" is the
// Main upload chain; a type without a row follows it.
export const UPLOAD_CHAIN_TYPES = ["main", "image", "document", "video", "ai-image", "avatar"] as const;
export type UploadChainType = (typeof UPLOAD_CHAIN_TYPES)[number];

export interface MediaUploadChainRow {
  type: UploadChainType;
  accountIds: string[];
  updatedById: string | null;
  updatedAt: Date;
}

export interface MediaUploadChainRepo {
  list(): Promise<MediaUploadChainRow[]>;
  /** Takes a removed account out of every chain. A chain left empty goes too, so its type follows the Main upload chain. */
  dropAccount(accountId: string, updatedById: string): Promise<void>;
  /**
   * Saves the type's chain, or removes it (`accountIds: null`: the type follows the
   * Main upload chain again). Only while it still equals `expected` (null: no chain),
   * in one statement, so a change made meanwhile is never overwritten. True when written.
   */
  replace(type: UploadChainType, expected: string[] | null, accountIds: string[] | null, updatedById: string): Promise<boolean>;
  /** Adds the account to the end of a saved chain. False when it is there already, or no chain is saved. */
  append(type: UploadChainType, accountId: string, updatedById: string): Promise<boolean>;
}

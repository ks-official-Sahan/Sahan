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
  put(chain: Omit<MediaUploadChainRow, "updatedAt">): Promise<void>;
  /** The type follows the Main upload chain again. True when it had a chain of its own. */
  remove(type: UploadChainType): Promise<boolean>;
  /** Takes a removed account out of every chain. A chain left empty goes too, so its type follows the Main upload chain. */
  dropAccount(accountId: string, updatedById: string): Promise<void>;
}

// Media accounts added in the admin panel (table media_accounts, spec #198).
// `settings` is public; `sealed` holds the secret fields, sealed one by one
// (packages/media-kit seal.ts); `hints` the last 4 characters of each, for
// developers only.
export interface MediaAccountRow {
  id: string;
  /** cloudinary, r2 or s3; checked when the account is built (media-kit build-account.ts). */
  provider: string;
  name: string;
  settings: Record<string, string>;
  sealed: string;
  hints: Record<string, string>;
  readOnly: boolean;
  storageCapBytes: number | null;
  creditCap: number | null;
  testedAt: Date | null;
  /** Null until a connection test has run. */
  testPassed: boolean | null;
  testFailedStep: string | null;
  /** The last figures the service gave, kept when a later try fails. */
  measuredAt: Date | null;
  measuredBytes: number | null;
  measurement: unknown;
  /** The latest try: why it gave no figures, or where a long listing goes on. */
  measurementState: unknown;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewMediaAccount = Pick<MediaAccountRow, "id" | "provider" | "name" | "settings" | "sealed" | "hints"> &
  Partial<Omit<MediaAccountRow, "createdAt" | "updatedAt">>;

/** The id and the service never change: every stored file names its account. */
export type MediaAccountPatch = Partial<Omit<MediaAccountRow, "id" | "provider" | "createdAt" | "updatedAt">>;

/** What still names an account, so it cannot be removed. */
export interface AccountFiles {
  files: number;
  /** Media files and Feedback avatars in the trash. */
  trashed: number;
  avatars: number;
  /** Files being moved from or to the account, and copies on it that a move has not deleted yet. */
  moving: number;
}

/** Whether anything still needs the account. */
export const holdsFiles = ({ files, trashed, avatars, moving }: AccountFiles) => files + trashed + avatars + moving > 0;

export interface MediaAccountRepo {
  /** Oldest first. */
  list(): Promise<MediaAccountRow[]>;
  get(id: string): Promise<MediaAccountRow | null>;
  /** Throws UniqueViolation when the id is taken. */
  create(account: NewMediaAccount): Promise<void>;
  /** Writes only the fields given. True when the account exists. */
  update(id: string, patch: MediaAccountPatch): Promise<boolean>;
  /** Replaces only the sealed text, and only while it still equals `expected`. True when written. */
  replaceSealed(id: string, expected: string, sealed: string): Promise<boolean>;
  /**
   * For the transaction that saves a file: keeps the account from being removed
   * until it ends. False when the panel has no such account (any more). Holds
   * do not wait for each other.
   */
  hold(id: string): Promise<boolean>;
  /** `hold` for every account; their ids. For the transaction that saves an Upload chain, so it never names a removed account. */
  holdAll(): Promise<string[]>;
  /**
   * For the transaction that removes the account: waits for every hold, then
   * keeps new ones out. False when there is no such account. Count its files
   * after this, not before.
   */
  lock(id: string): Promise<boolean>;
  /** Counted in one statement, so a file on its way to or from the trash is never missed. */
  filesOf(id: string): Promise<AccountFiles>;
  /** True when an account was removed. Its files are not checked here. */
  remove(id: string): Promise<boolean>;
}

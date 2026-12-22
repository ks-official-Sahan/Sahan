// The saved AI configuration, one row per version. The newest row is the current one.
export interface AiConfigRow {
  version: number;
  config: unknown;
  summary: string | null;
  reason: string;
  authorId: string | null;
  authorEmail: string | null;
  authorRole: string | null;
  createdAt: Date;
}

export type AiConfigInsert = Omit<AiConfigRow, "createdAt">;

/** A version without its configuration: what the history list needs. */
export type AiConfigSummary = Omit<AiConfigRow, "config">;

export interface AiConfigRepo {
  /** The newest version, or null before the first save. One indexed read (version is unique). */
  latest(): Promise<AiConfigRow | null>;
  /** One version by number, or null. */
  version(version: number): Promise<AiConfigRow | null>;
  /** The newest `limit` versions, newest first, without their configuration (one query). */
  history(limit: number): Promise<AiConfigSummary[]>;
  /** Throws UniqueViolation when another save took this version first. */
  insert(row: AiConfigInsert): Promise<void>;
  /** Deletes every version older than the newest `keep`. Returns the rows deleted. */
  pruneOld(keep: number): Promise<number>;
}

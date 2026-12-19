import type { ApiClientConfig } from "@/lib/api-clients/config";

export interface ApiClientView {
  id: string;
  name: string;
  keyId: string;
  lastUsedAt: Date | null;
  createdAt: Date;
  /** When the rotated-out secret stops working; null when none is kept. May be in the past. */
  previousSecretUntil: Date | null;
  /** As stored; read it through parseApiClientConfig (lib/api-clients/config.ts). */
  config: unknown;
}

export interface ApiClientRepo {
  list(): Promise<ApiClientView[]>;
  count(): Promise<number>;
  /** The client and its sealed secret, by its public key id. */
  findByKeyId(
    keyId: string
  ): Promise<{
    id: string;
    secretCipher: string;
    previousSecretCipher: string | null;
    previousSecretUntil: Date | null;
    lastUsedAt: Date | null;
    config: unknown;
  } | null>;
  create(input: { name: string; keyId: string; secretCipher: string; createdById: string | null; config: ApiClientConfig }): Promise<ApiClientView>;
  /** Replaces what the client's feed shows. Null when there is no such client. */
  setConfig(id: string, config: ApiClientConfig): Promise<ApiClientView | null>;
  /**
   * Replaces the secret. With `keepPreviousUntil` the replaced secret stays valid
   * until then; with null it stops now. Either way a secret kept by an earlier
   * rotation is dropped, so at most two are ever valid. Call inside a transaction.
   */
  rotate(id: string, secretCipher: string, keepPreviousUntil: Date | null): Promise<ApiClientView | null>;
  /** Drops the rotated-out secret now. Null when there is no such client. */
  endOverlap(id: string): Promise<ApiClientView | null>;
  delete(id: string): Promise<ApiClientView | null>;
  touch(id: string, at: Date): Promise<void>;
  find(id: string): Promise<ApiClientView | null>;
  /** Adds one request to the client's count for the UTC day of `at`. */
  recordUse(id: string, at: Date, outcome: ApiUseOutcome): Promise<void>;
  /** One client's days since `since`, newest first. */
  usage(id: string, since: Date): Promise<ApiUsageDay[]>;
  /** Every client's days since `since`, keyed by client id, newest first. One query for the whole list. */
  usageByClient(since: Date): Promise<Map<string, ApiUsageDay[]>>;
  /** Deletes usage rows whose day is before `day` (a usageDay key). Returns the rows deleted. */
  pruneUsageBefore(day: Date): Promise<number>;
}

/** ok: answered. limited: refused by the per-client rate limit. failed: GitHub data was unavailable (503). */
export type ApiUseOutcome = "ok" | "limited" | "failed";
export type ApiUsageCounts = Record<ApiUseOutcome, number>;
export interface ApiUsageDay extends ApiUsageCounts {
  day: Date;
}

/** Midnight UTC of the day `at` falls in: the key of a usage row. */
export const usageDay = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));

// Saved provider credentials, one row per provider (table ai_credentials, #132).
// `sealed` is the provider's set sealed field by field (packages/ai-core seal.ts);
// `hints` holds the last 4 characters of each secret, for developers only.
export interface AiCredentialRow {
  providerId: string;
  sealed: string;
  hints: Record<string, string>;
  updatedById: string | null;
  updatedAt: Date;
}

export interface AiCredentialRepo {
  list(): Promise<AiCredentialRow[]>;
  get(providerId: string): Promise<AiCredentialRow | null>;
  put(row: Omit<AiCredentialRow, "updatedAt">): Promise<void>;
  /** True when a row was removed. */
  remove(providerId: string): Promise<boolean>;
  /** Replaces only the sealed text, and only while it still equals `expected` (ticket #137). True when written. */
  replaceSealed(providerId: string, expected: string, sealed: string): Promise<boolean>;
}

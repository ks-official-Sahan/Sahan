export interface ApiClientView {
  id: string;
  name: string;
  keyId: string;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface ApiClientRepo {
  list(): Promise<ApiClientView[]>;
  count(): Promise<number>;
  /** The client and its sealed secret, by its public key id. */
  findByKeyId(keyId: string): Promise<{ id: string; secretCipher: string; lastUsedAt: Date | null } | null>;
  create(input: { name: string; keyId: string; secretCipher: string; createdById: string | null }): Promise<ApiClientView>;
  rotate(id: string, secretCipher: string): Promise<ApiClientView | null>;
  delete(id: string): Promise<ApiClientView | null>;
  touch(id: string, at: Date): Promise<void>;
}

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

// Saved Media account credentials are sealed with AES-256-GCM. The key is passed in
// as a parameter: nothing here reads the environment. Each value gets a fresh IV; the
// account id and the field name are bound as additional data, so a value moved to
// another row or field does not open. Errors never carry a value.

export const MIN_CREDENTIAL_KEY_LENGTH = 32;

export type CredentialKeyProblem = "missing" | "short";

/** Why the key cannot seal values, or null when it can. */
export function credentialKeyProblem(secret: string | undefined): CredentialKeyProblem | null {
  const value = secret?.trim() ?? "";
  if (!value) return "missing";
  return value.length < MIN_CREDENTIAL_KEY_LENGTH ? "short" : null;
}

/** Names the key in stored rows without revealing it: 12 hex of a SHA-256 over a fixed prefix and the key. */
export function credentialKeyId(secret: string): string {
  return createHash("sha256").update("media-kit/credentials/key-id/v1|").update(secret).digest("hex").slice(0, 12);
}

function keyFor(secret: string): Buffer {
  const problem = credentialKeyProblem(secret);
  if (problem) throw new Error(`credential key ${problem}`);
  return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), "media-kit/credentials/v1", 32));
}

const aad = (accountId: string, field: string) => Buffer.from(`media-credential|${accountId}|${field}`, "utf8");

function sealValue(secret: string, accountId: string, field: string, value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  cipher.setAAD(aad(accountId, field));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const parts = [credentialKeyId(secret), iv, cipher.getAuthTag(), body].map((part, index) => (index === 0 ? part : (part as Buffer).toString("base64url")));
  return ["v1", ...parts].join(".");
}

function openValue(secret: string, accountId: string, field: string, sealed: string): string {
  const [version, keyId, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || keyId !== credentialKeyId(secret) || !iv || !tag || !body) throw new Error("credential not readable with this key");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(secret), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAAD(aad(accountId, field));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

/** One account's secret fields, sealed field by field, as JSON text to store. */
export function sealSecretSet(secret: string, accountId: string, values: Record<string, string>): string {
  const sealed: Record<string, string> = {};
  for (const [field, value] of Object.entries(values)) sealed[field] = sealValue(secret, accountId, field, value);
  return JSON.stringify(sealed);
}

/** The usable keys, current first: the current one and, if valid and different, the one before the last rotation. */
export function credentialKeys(current: string | undefined, previous: string | undefined): string[] {
  const keys = [current, previous].filter((key): key is string => credentialKeyProblem(key) === null);
  return keys.filter((key, index) => keys.indexOf(key) === index);
}

/** Why the previous key cannot be used, or null when it is unset or valid. Unset is not a problem. */
export function previousKeyProblem(previous: string | undefined): CredentialKeyProblem | null {
  return previous?.trim() ? credentialKeyProblem(previous) : null;
}

/** The key id each field of a stored set was sealed with, read from the text alone: no key is needed. */
export function sealedKeyIds(stored: string): string[] {
  return Object.values(JSON.parse(stored) as Record<string, string>).map((sealed) => sealed.split(".")[1] ?? "");
}

/**
 * Opens a stored set with whichever key each field names in its id. Throws when a field's key is not in the list.
 * The key is picked by id, never by trying every key.
 */
export function openSecretSet(secrets: readonly string[], accountId: string, stored: string): Record<string, string> {
  const byId = new Map(secrets.map((secret) => [credentialKeyId(secret), secret]));
  const parsed = JSON.parse(stored) as Record<string, string>;
  const values: Record<string, string> = {};
  for (const [field, sealed] of Object.entries(parsed)) {
    const secret = byId.get(sealed.split(".")[1] ?? "");
    if (!secret) throw new Error("credential not readable with the keys given");
    values[field] = openValue(secret, accountId, field, sealed);
  }
  return values;
}

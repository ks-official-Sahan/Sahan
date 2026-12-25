import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Endpoint signing secrets are shown once and stored encrypted (AES-256-GCM),
// never hashed: the server must read them back to sign each delivery. The
// key is derived from INTERNAL_SIGNING_SECRET, passed in by the caller, so
// this module never reads env and rotating that secret needs no code change
// (endpoints then need a new secret: "Rotate secret" in the admin).

const INFO = "sahan/webhook-secret/v1";

function key(master: string, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", master, "", info, 32));
}

export function newWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

/** `info` names the use, so a value sealed for one never opens as another. */
export function sealBytes(value: Buffer, master: string, info: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(master, info), iv);
  const body = Buffer.concat([cipher.update(value), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

/** Throws when the cipher was made with another key or use, or was altered. */
export function openBytes(sealed: string, master: string, info: string): Buffer {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Unknown sealed format.");
  const decipher = createDecipheriv("aes-256-gcm", key(master, info), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]);
}

export const sealSecret = (secret: string, master: string): string => sealBytes(Buffer.from(secret, "utf8"), master, INFO);

export const openSecret = (sealed: string, master: string): string => openBytes(sealed, master, INFO).toString("utf8");

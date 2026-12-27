import { createHash } from "node:crypto";

import { openObject, putObjectStream } from "@sahan-sac/media-kit/bucket";
import type { CloudinaryClient } from "@sahan-sac/media-kit/cloudinary";
import { contentTypeFor } from "@sahan-sac/media-kit/config";
import { StorageError } from "@sahan-sac/media-kit/storage";

import type { MediaAccount } from "../registry";

// Copies one file from a Media account to another and reads a copy back (spec
// #199). Streams, so a 100 MB video is never held in memory. Nothing here
// touches the database.

export interface StoredAt {
  account: MediaAccount;
  publicId: string;
  url: string;
  resourceType: "image" | "video";
}

export interface Fingerprint {
  bytes: number;
  sha256: string;
}

export interface CopyTarget {
  account: MediaAccount;
  /** Chosen by the caller and saved first, so a copy cut off half-way can be found again. */
  publicId: string;
  format: string;
}

export interface MoveFiles {
  /** Null when the source is not there. Throws a StorageError when an account refuses or does not answer. */
  copy(from: StoredAt, to: CopyTarget, signal: AbortSignal): Promise<(Fingerprint & { publicId: string; url: string }) | null>;
  /** Reads the whole file again. Null when it is not there. */
  read(file: StoredAt, signal: AbortSignal): Promise<Fingerprint | null>;
  /** True when it is gone, also when it was already. */
  remove(file: Omit<StoredAt, "url">): Promise<boolean>;
}

export interface CopyClients {
  fetchFor(account: MediaAccount): typeof fetch;
  cloudinaryFor(account: Extract<MediaAccount, { provider: "cloudinary" }>): Pick<CloudinaryClient, "uploadFromUrl">;
  remove: MoveFiles["remove"];
  /** For Cloudinary's delivery addresses. */
  fetch?: typeof fetch;
}

/** A file whose size is not stated is held in memory, up to this. */
const MAX_BUFFERED_BYTES = 25 * 1024 * 1024;

const unavailable = (account: MediaAccount, message: string, cause?: unknown) => new StorageError("unavailable", message, { accountId: account.id, cause });

export function moveFiles(clients: CopyClients): MoveFiles {
  /** The original: a Cloudinary address without a transformation is the file as it was uploaded. */
  async function open(file: StoredAt, signal: AbortSignal): Promise<{ body: ReadableStream<Uint8Array>; bytes: number | null } | null> {
    const { account } = file;
    if (account.provider !== "cloudinary") return openObject(account, file.publicId, signal, clients.fetchFor(account));
    // The address comes from a saved row: only this account's own files are read.
    if (!file.url.startsWith(`https://res.cloudinary.com/${account.cloudName}/`)) throw new StorageError("rejected", "The file's address is not one of its account's", { accountId: account.id });
    const response = await (clients.fetch ?? fetch)(file.url, { headers: { "accept-encoding": "identity" }, redirect: "error", signal }).catch((error: unknown) => {
      throw unavailable(account, `${account.id} did not answer`, error);
    });
    if (response.ok && response.body) {
      const length = response.headers.get("content-length");
      return { body: response.body as ReadableStream<Uint8Array>, bytes: length === null || response.headers.has("content-encoding") ? null : Number(length) };
    }
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404) return null;
    // Cloudinary refuses to deliver some files (PDF and ZIP on a free plan) until its settings allow it.
    if (response.status === 401 || response.status === 403) throw new StorageError("rejected", `${account.id} does not deliver this file (${response.status})`, { status: response.status, accountId: account.id });
    throw unavailable(account, `${account.id} answered ${response.status}`);
  }

  /** Counts and hashes what passes through. */
  function meter() {
    const hash = createHash("sha256");
    let bytes = 0;
    return {
      stream: new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          hash.update(chunk);
          bytes += chunk.byteLength;
          controller.enqueue(chunk);
        },
      }),
      result: (): Fingerprint => ({ bytes, sha256: hash.digest("hex") }),
    };
  }

  async function fingerprint(account: MediaAccount, body: ReadableStream<Uint8Array>): Promise<Fingerprint> {
    const { stream, result } = meter();
    try {
      await body.pipeThrough(stream).pipeTo(new WritableStream());
    } catch (error) {
      throw unavailable(account, `${account.id} stopped sending the file`, error);
    }
    return result();
  }

  async function buffered(account: MediaAccount, body: ReadableStream<Uint8Array>): Promise<{ body: ReadableStream<Uint8Array>; bytes: number }> {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BUFFERED_BYTES) break;
        chunks.push(chunk);
      }
    } catch (error) {
      throw unavailable(account, `${account.id} stopped sending the file`, error);
    }
    if (bytes > MAX_BUFFERED_BYTES) throw new StorageError("rejected", `${account.id} does not say how large the file is`, { accountId: account.id });
    return { body: new Blob(chunks as BlobPart[]).stream() as ReadableStream<Uint8Array>, bytes };
  }

  async function read(file: StoredAt, signal: AbortSignal): Promise<Fingerprint | null> {
    const opened = await open(file, signal);
    return opened && fingerprint(file.account, opened.body);
  }

  return {
    read,
    remove: clients.remove,
    async copy(from, to, signal) {
      const { account } = to;
      if (account.provider === "cloudinary") {
        const source = await read(from, signal);
        if (!source) return null;
        const stored = await clients.cloudinaryFor(account).uploadFromUrl({ url: from.url, publicId: to.publicId, resourceType: from.resourceType, signal });
        return { ...source, publicId: stored.public_id, url: stored.secure_url };
      }
      const contentType = contentTypeFor(to.format);
      if (!contentType) throw new StorageError("rejected", `${to.format} files cannot be stored`, { accountId: account.id });
      const opened = await open(from, signal);
      if (!opened) return null;
      const { body, bytes } = opened.bytes === null ? await buffered(from.account, opened.body) : { body: opened.body, bytes: opened.bytes };
      const { stream, result } = meter();
      const { url } = await putObjectStream(account, { key: to.publicId, body: body.pipeThrough(stream), bytes, contentType, signal }, clients.fetchFor(account));
      return { ...result(), publicId: to.publicId, url };
    },
  };
}

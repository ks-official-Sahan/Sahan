import { randomBytes } from "node:crypto";

import type { StorageAccount } from "@sahan-sac/media-kit/accounts";
import { deleteObject, newObjectKey, objectApiUrl, putObject } from "@sahan-sac/media-kit/bucket";
import { CloudinaryClient } from "@sahan-sac/media-kit/cloudinary";

import { MEDIA_UPLOAD_FOLDER } from "@/lib/media/folder";

// The connection test of a Media account (spec #198): the same four things a
// real upload needs, on one tiny file with a random name. Every request goes
// through `fetchFn`, which for a panel bucket is the guarded one (registry.ts).

/**
 * write: the credentials may store a file; read: it is served at the public
 * address; browser: the bucket lets this site's pages upload (CORS); delete.
 */
export type ConnectionStep = "write" | "read" | "browser" | "delete";
export type ConnectionResult = { passed: true } | { passed: false; step: ConnectionStep };

const STEP_TIMEOUT_MS = 6_000;
/** Under the upload folder, because the keys may be limited to it. */
const FOLDER = `${MEDIA_UPLOAD_FOLDER}/connection-test`;
/** One transparent pixel: both services take it. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const PNG_MARK = PIXEL.subarray(0, 8);

interface Probe {
  /** Where the file is served from. */
  write(): Promise<string>;
  /** The address a browser uploads to; null when no rule of ours decides it (Cloudinary). */
  uploadUrl: string | null;
  remove(): Promise<boolean>;
}

function probeOf(account: StorageAccount, fetchFn: typeof fetch): Probe {
  if (account.provider !== "cloudinary") {
    const key = newObjectKey(FOLDER, "png");
    return {
      write: async () => (await putObject(account, key, PIXEL, "image/png", fetchFn)).url,
      uploadUrl: objectApiUrl(account, key),
      remove: () => deleteObject(account, key, fetchFn),
    };
  }
  const client = new CloudinaryClient({ cloudName: account.cloudName, apiKey: account.apiKey, apiSecret: account.apiSecret, fetch: fetchFn });
  const name = randomBytes(12).toString("hex");
  let publicId = `${FOLDER}/${name}`;
  return {
    async write() {
      const stored = await client.uploadBase64({ dataUri: `data:image/png;base64,${PIXEL.toString("base64")}`, folder: FOLDER, publicId: name });
      if (!stored) throw new Error("not stored");
      publicId = stored.public_id;
      return stored.secure_url;
    },
    uploadUrl: null,
    remove: () => client.deleteAsset(publicId),
  };
}

/** True when the address answers with a PNG: some hosts answer every address with a page. */
async function servesImage(url: string, fetchFn: typeof fetch): Promise<boolean> {
  const response = await fetchFn(url, { signal: AbortSignal.timeout(STEP_TIMEOUT_MS), cache: "no-store" });
  const reader = response.body?.getReader();
  if (!reader) return false;
  // Only the first bytes: the address may be any server, with an answer of any size.
  let start = Buffer.alloc(0);
  while (response.ok && start.length < PNG_MARK.length) {
    const { done, value } = await reader.read();
    if (done) break;
    start = Buffer.concat([start, value]);
  }
  await reader.cancel().catch(() => undefined);
  return start.subarray(0, PNG_MARK.length).equals(PNG_MARK);
}

const lists = (header: string | null, wanted: string) => (header ?? "").split(",").some((each) => ["*", wanted].includes(each.trim().toLowerCase()));

/** The browser's own question before an upload (upload-client.ts): may this site PUT a file with a content type here? */
async function browserMayUpload(url: string, siteOrigin: string, fetchFn: typeof fetch): Promise<boolean> {
  const response = await fetchFn(url, {
    method: "OPTIONS",
    headers: { origin: siteOrigin, "access-control-request-method": "PUT", "access-control-request-headers": "content-type" },
    signal: AbortSignal.timeout(STEP_TIMEOUT_MS),
  });
  await response.body?.cancel().catch(() => undefined);
  const { headers } = response;
  return response.ok && lists(headers.get("access-control-allow-origin"), siteOrigin.toLowerCase()) && lists(headers.get("access-control-allow-methods"), "put") && lists(headers.get("access-control-allow-headers"), "content-type");
}

/** Runs the test. The first step that failed is the answer; the delete is tried whatever happened before it. */
export async function testConnection(account: StorageAccount, deps: { fetchFn: typeof fetch; siteOrigin: string }): Promise<ConnectionResult> {
  const { fetchFn, siteOrigin } = deps;
  const probe = probeOf(account, fetchFn);
  const { uploadUrl } = probe;
  let step: ConnectionStep | null = "write";
  try {
    const url = await probe.write();
    step = "read";
    if (await servesImage(url, fetchFn)) {
      step = "browser";
      if (uploadUrl === null || (await browserMayUpload(uploadUrl, siteOrigin, fetchFn))) step = null;
    }
  } catch {
    // `step` names it. The service's own words may quote what was sent, so they go no further.
  }
  // Also after a failed write: the file may have been stored and only the answer lost.
  const removed = await probe.remove().catch(() => false);
  if (step === null && !removed) step = "delete";
  return step === null ? { passed: true } : { passed: false, step };
}

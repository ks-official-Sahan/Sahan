import "server-only";

import type { MediaEnv } from "./env";
import { signCloudinaryUpload } from "./signature";
import { classifyFailure, StorageError } from "./storage";

// Cloudinary Admin API client with injectable fetch for testing.
// All requests use HTTP Basic Auth (not signed URLs).
// Never log or print credentials.

export type WarnFn = (message: string, meta?: unknown) => void;
const noopWarn: WarnFn = () => {};

export interface CloudinaryClientConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  fetch?: FetchFn;
  onWarn?: WarnFn;
}

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Cloudinary credentials from a parsed env, or null when any are missing. */
export function cloudinaryConfigFromEnv(env: MediaEnv): CloudinaryConfig | null {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return null;
  return { cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET };
}

export interface CloudinaryAsset {
  public_id: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  folder: string;
  secure_url: string;
  created_at: string;
}

/** How Cloudinary files an asset: PDFs are `image`, audio is `video`. */
export type CloudinaryResourceType = "image" | "video";

/** One row of a listing. Cloudinary leaves the folder out of it. */
export type CloudinaryListedAsset = Omit<CloudinaryAsset, "folder"> & { resource_type: CloudinaryResourceType };

export interface CloudinaryAssetPage {
  assets: CloudinaryListedAsset[];
  /** Pass as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

export interface UploadBase64Result {
  public_id: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  folder: string;
  secure_url: string;
}

export type FetchFn = typeof fetch;

// A hung Cloudinary call must fail on its own clock, not hold the function
// until the platform kills it at 60 s.
const ADMIN_API_TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 20_000;
// The most Cloudinary returns in one listing.
const LIST_PAGE_SIZE = "500";

export class CloudinaryClient {
  private apiKey: string;
  private apiSecret: string;
  private cloudName: string;
  private fetchFn: FetchFn;
  private warn: WarnFn;

  constructor(config: CloudinaryClientConfig) {
    this.apiKey = config.apiKey || "";
    this.apiSecret = config.apiSecret || "";
    this.cloudName = config.cloudName || "";
    this.fetchFn = config.fetch ?? fetch;
    this.warn = config.onWarn ?? noopWarn;
  }

  private authHeader(): string {
    const credentials = Buffer.from(`${this.apiKey}:${this.apiSecret}`).toString("base64");
    return `Basic ${credentials}`;
  }

  // Fetch asset metadata (Admin API: GET resources/<resource type>/upload/<public_id>).
  // The delivery type segment is required: without it Cloudinary reads the
  // first folder of the public id as the type and answers 404.
  // Null only when Cloudinary says the asset does not exist (404). Any other
  // failure throws a StorageError, so an outage never reads as a missing file.
  async getAsset(publicId: string, resourceType: CloudinaryResourceType = "image"): Promise<CloudinaryAsset | null> {
    return this.read<CloudinaryAsset>(`${resourceType}/upload/${publicId.split("/").map(encodeURIComponent).join("/")}`);
  }

  // One page of the assets whose public id starts with `prefix` (Admin API:
  // GET resources/<resource type>/upload). Any failure throws a StorageError,
  // so an outage never reads as an empty folder.
  async listAssets(input: { prefix: string; resourceType?: CloudinaryResourceType; cursor?: string }): Promise<CloudinaryAssetPage> {
    const query = new URLSearchParams({ prefix: input.prefix, max_results: LIST_PAGE_SIZE });
    if (input.cursor) query.set("next_cursor", input.cursor);
    const page = await this.read<{ resources?: CloudinaryListedAsset[]; next_cursor?: string }>(`${input.resourceType ?? "image"}/upload?${query}`);
    if (!Array.isArray(page?.resources)) throw new StorageError("unavailable", "cloudinary listing was not readable");
    return { assets: page.resources, nextCursor: page.next_cursor ?? null };
  }

  /** GET below `resources/`: null only for a 404, a StorageError for any other failure. */
  private async read<T>(path: string): Promise<T | null> {
    if (!this.apiKey || !this.apiSecret || !this.cloudName) {
      throw new Error("Cloudinary credentials not configured");
    }

    const url = `https://api.cloudinary.com/v1_1/${this.cloudName}/resources/${path}`;
    try {
      const response = await this.fetchFn(url, {
        method: "GET",
        headers: {
          Authorization: this.authHeader(),
        },
        signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
      });

      if (response.status === 404) return null;
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new StorageError(classifyFailure("cloudinary", response.status, body), `cloudinary lookup failed with ${response.status}`, { status: response.status });
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError("unavailable", "cloudinary did not answer", { cause: error });
    }
  }

  // Delete asset from Cloudinary (Admin API: DELETE resources/<resource type>/upload).
  // True when it is gone, including when it was already gone. The wrong
  // resource type also reads as already gone, and leaves the file there.
  async deleteAsset(publicId: string, resourceType: CloudinaryResourceType = "image"): Promise<boolean> {
    if (!this.apiKey || !this.apiSecret || !this.cloudName) {
      throw new Error("Cloudinary credentials not configured");
    }

    try {
      const query = new URLSearchParams({ "public_ids[]": publicId });
      const url = `https://api.cloudinary.com/v1_1/${this.cloudName}/resources/${resourceType}/upload?${query}`;
      const response = await this.fetchFn(url, {
        method: "DELETE",
        headers: { Authorization: this.authHeader() },
        signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.warn("cloudinary delete failed", { status: response.status });
        return false;
      }
      const data = (await response.json()) as { deleted?: Record<string, string> };
      const state = data.deleted?.[publicId];
      return state === "deleted" || state === "not_found";
    } catch (error) {
      this.warn("cloudinary delete failed", { error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  // Cloudinary reads the file from `url` itself, so nothing passes through this
  // server. `publicId` is the full id, folder included. Any failure throws a
  // StorageError, so a caller can tell a full account from a refused file.
  async uploadFromUrl(input: { url: string; publicId: string; resourceType: CloudinaryResourceType; signal: AbortSignal }): Promise<UploadBase64Result> {
    if (!this.apiKey || !this.apiSecret || !this.cloudName) {
      throw new Error("Cloudinary credentials not configured");
    }
    const params = { public_id: input.publicId, timestamp: Math.floor(Date.now() / 1000).toString() };
    const body = new URLSearchParams({ ...params, file: input.url, api_key: this.apiKey, signature: signCloudinaryUpload(params, this.apiSecret) });
    try {
      const response = await this.fetchFn(`https://api.cloudinary.com/v1_1/${this.cloudName}/${input.resourceType}/upload`, { method: "POST", body, signal: input.signal });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new StorageError(classifyFailure("cloudinary", response.status, text), `cloudinary upload failed with ${response.status}`, { status: response.status });
      }
      return (await response.json()) as UploadBase64Result;
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError("unavailable", "cloudinary did not answer", { cause: error });
    }
  }

  // Server-side upload for AI-generated images (lib/media/service.ts's
  // registerGeneratedImage): the admin never sees the bytes and there is no
  // browser file input, so this bypasses the unsigned-widget flow that
  // /api/admin/uploads/sign issues signatures for, and instead signs this one
  // upload request directly with the same HMAC helper that flow uses
  // (lib/media/signature.ts's signCloudinaryUpload), sending the image as a
  // base64 data URI in `file`.
  async uploadBase64(input: { dataUri: string; folder: string; publicId?: string }): Promise<UploadBase64Result | null> {
    if (!this.apiKey || !this.apiSecret || !this.cloudName) {
      throw new Error("Cloudinary credentials not configured");
    }

    try {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const paramsToSign: Record<string, string> = { folder: input.folder, timestamp };
      if (input.publicId) paramsToSign.public_id = input.publicId;
      const signature = signCloudinaryUpload(paramsToSign, this.apiSecret);

      const body = new URLSearchParams({
        file: input.dataUri,
        api_key: this.apiKey,
        timestamp,
        folder: input.folder,
        signature,
        ...(input.publicId ? { public_id: input.publicId } : {}),
      });

      const url = `https://api.cloudinary.com/v1_1/${this.cloudName}/image/upload`;
      const response = await this.fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });

      if (!response.ok) {
        // Cloudinary's error text names the cause (for example "Invalid
        // Signature") and never contains the secret.
        const detail = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        this.warn("cloudinary upload failed", { status: response.status, error: detail?.error?.message?.slice(0, 200) });
        return null;
      }
      return (await response.json()) as UploadBase64Result;
    } catch (error) {
      this.warn("cloudinary upload failed", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }
}

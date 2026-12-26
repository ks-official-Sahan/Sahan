import { deliveryHosts, uploadOrigins } from "@sahan-sac/media-kit/accounts";
import { ACCOUNT_FIELDS, buildStorageAccount } from "@sahan-sac/media-kit/build-account";

import type { MediaAccountRow } from "@/lib/data/media-accounts";

// The hosts of the panel's Media accounts for the admin content policy. proxy.ts
// cannot read the database, so it reads a copy in KV (lib/settings/kv.ts,
// written by host-copy.ts). Hosts only: no id, no path, no credential.

export interface MediaHosts {
  /** Where files are served from. */
  delivery: string[];
  /** Where a browser sends uploads. */
  upload: string[];
}

// The copy ends up in a response header: a plain https host, never a wildcard.
const HOST = /^https:\/\/[a-z0-9._-]{1,253}(?::\d{1,5})?$/;
const MAX_HOSTS = 1000;
const isHostList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_HOSTS && value.every((host) => typeof host === "string" && HOST.test(host));

/** The copy as stored, or null when it is not one: the environment's hosts then stand alone. */
export function parseMediaHosts(raw: unknown): MediaHosts | null {
  const { delivery, upload } = (raw ?? {}) as Partial<Record<keyof MediaHosts, unknown>>;
  return isHostList(delivery) && isHostList(upload) ? { delivery, upload } : null;
}

/** The hosts of these accounts. Read from the settings, so an account whose credentials do not open still shows its files. */
export function panelHosts(rows: ReadonlyArray<Pick<MediaAccountRow, "id" | "provider" | "settings" | "readOnly">>): MediaHosts {
  const accounts = rows.flatMap(({ id, provider, settings, readOnly }) => {
    const spec = Object.hasOwn(ACCOUNT_FIELDS, provider) ? ACCOUNT_FIELDS[provider as keyof typeof ACCOUNT_FIELDS] : [];
    const secrets = Object.fromEntries(spec.filter((field) => field.secret && field.required).map((field) => [field.name, "not-needed"]));
    const built = buildStorageAccount({ id, provider, settings: settings ?? {}, secrets, slot: 0, capBytes: null, readOnly });
    return built.ok ? [built.account] : [];
  });
  return {
    delivery: deliveryHosts(accounts).map((host) => `https://${host}`).filter((host) => HOST.test(host)),
    upload: uploadOrigins(accounts).filter((host) => HOST.test(host)),
  };
}

/** The policy's hosts: the environment's, which always serve their files, and the panel's. */
export function adminHosts(environment: { imgHosts: readonly string[]; connectHosts: readonly string[] }, panel: MediaHosts | null): { imgHosts: string[]; mediaHosts: string[]; connectHosts: string[] } {
  const delivery = [...new Set([...environment.imgHosts, ...(panel?.delivery ?? [])])];
  return { imgHosts: delivery, mediaHosts: delivery, connectHosts: [...new Set([...environment.connectHosts, ...(panel?.upload ?? [])])] };
}

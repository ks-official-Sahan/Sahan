import { bucketApiBase, storageAccountsFromEnv, type EnvSource, type StorageAccount } from "@sahan-sac/media-kit/accounts";
import { buildStorageAccount } from "@sahan-sac/media-kit/build-account";
import { credentialKeys, openSecretSet } from "@sahan-sac/media-kit/seal";

import { guardedFetch } from "@/lib/ai/credentials/address";
import type { MediaAccountRow } from "@/lib/data/media-accounts";

// Every Media account this server knows (spec #198): the ones added in the panel,
// then the Environment accounts. Pure: the rows, the keys and the environment are
// passed in (storage.ts), and no row, however damaged, makes this throw.

export type MediaAccount = StorageAccount & { source: "panel" | "environment" };

export type PanelAccount = Pick<MediaAccountRow, "id" | "provider" | "settings" | "sealed" | "readOnly" | "storageCapBytes" | "testPassed">;

export interface MediaRegistry {
  /** Every account, to find the one that holds a file. */
  accounts: MediaAccount[];
  /**
   * The accounts new files may go to, in order: the panel accounts that passed
   * their test and are not read-only, or the Environment accounts while there is
   * none (without the ones imported and set to read-only in the panel). A full panel account still counts, so it does not bring those back.
   */
  uploads: MediaAccount[];
  /** What was skipped or wrong: ids, field and variable names, never a value. */
  problems: string[];
}

function openAccount(row: PanelAccount, slot: number, keys: readonly string[]): { account: StorageAccount } | { problem: string } {
  let secrets: Record<string, string>;
  try {
    secrets = openSecretSet(keys, row.id, row.sealed);
  } catch {
    return { problem: `Media account "${row.id}": its saved credentials do not open with MEDIA_CREDENTIALS_KEY; skipped` };
  }
  const built = buildStorageAccount({ id: row.id, provider: row.provider, settings: row.settings ?? {}, secrets, slot, capBytes: row.storageCapBytes, readOnly: row.readOnly });
  if (built.ok) return { account: built.account };
  return { problem: `Media account "${row.id}": ${built.problems.map((problem) => `${problem.field} ${problem.message}`).join(", ")}; skipped` };
}

export interface PanelSource {
  rows: readonly PanelAccount[];
  /** MEDIA_CREDENTIALS_KEY, passed in. */
  secret: string | undefined;
  /** MEDIA_CREDENTIALS_KEY_PREVIOUS, passed in: opens what a rotation has not resealed yet. */
  previousSecret?: string;
}

export function buildRegistry(input: PanelSource & { env: EnvSource }): MediaRegistry {
  const keys = credentialKeys(input.secret, input.previousSecret);
  const problems: string[] = [];
  const panel: MediaAccount[] = [];
  const uploads: MediaAccount[] = [];
  input.rows.forEach((row, slot) => {
    const opened = openAccount(row, slot, keys);
    if ("problem" in opened) {
      problems.push(opened.problem);
      return;
    }
    const account: MediaAccount = { ...opened.account, source: "panel" };
    panel.push(account);
    if (row.testPassed && !row.readOnly) uploads.push(account);
  });

  // A skipped panel account does not hide the Environment account it was imported from.
  const fromPanel = new Set(panel.map((account) => account.id));
  const fromEnv = storageAccountsFromEnv(input.env);
  const environment = fromEnv.accounts.map((account): MediaAccount => ({ ...account, source: "environment" }));
  // While no panel account takes files, an account imported but not tested yet keeps
  // taking them with its environment credentials. Read-only is a choice, so it holds for both.
  const readOnly = new Set(input.rows.filter((row) => row.readOnly).map((row) => row.id));
  return {
    accounts: [...panel, ...environment.filter((account) => !fromPanel.has(account.id))],
    uploads: uploads.length > 0 ? uploads : environment.filter((account) => !readOnly.has(account.id)),
    problems: [...problems, ...fromEnv.problems],
  };
}

/** The account that holds a file: the one that takes new files under this id first, so a file is found with the credentials that stored it. */
export function accountById(registry: MediaRegistry, id: string): MediaAccount | null {
  const has = (account: MediaAccount) => account.id === id;
  return registry.uploads.find(has) ?? registry.accounts.find(has) ?? null;
}

/** How long one server keeps the accounts it read: another one's change is seen within this time. */
const REGISTRY_TTL_MS = 30_000;

/**
 * The registry, read once and shared for REGISTRY_TTL_MS. When the rows cannot
 * be read, the Environment accounts stand, and the next read asks again.
 */
export function registryReader(deps: { load: () => Promise<PanelSource>; env: EnvSource; onUnreadable: (error: unknown) => void; now?: () => number }) {
  const now = deps.now ?? Date.now;
  let kept: { at: number; value: Promise<MediaRegistry> } | null = null;
  return {
    /** `maxAgeMs`: the oldest copy the caller accepts. */
    read(maxAgeMs = REGISTRY_TTL_MS): Promise<MediaRegistry> {
      if (kept && now() - kept.at < maxAgeMs) return kept.value;
      const entry = {
        at: now(),
        value: deps.load().then(
          (source) => buildRegistry({ ...source, env: deps.env }),
          (error: unknown) => {
            if (kept === entry) kept = null;
            deps.onUnreadable(error);
            return buildRegistry({ rows: [], secret: undefined, env: deps.env });
          },
        ),
      };
      kept = entry;
      return entry.value;
    },
    drop(): void {
      kept = null;
    },
  };
}

/**
 * The fetch for the server's own requests to an account. A panel bucket's
 * addresses were typed by a person: the host must resolve to a public address, the request
 * connects only to that address, and a redirect is refused. `base` is for tests.
 */
export function accountFetch(account: MediaAccount, base?: typeof fetch): typeof fetch {
  if (account.source === "environment" || account.provider === "cloudinary") return base ?? fetch;
  return guardedFetch(new Set([bucketApiBase(account), account.publicUrl].map((address) => new URL(address).origin)), base);
}

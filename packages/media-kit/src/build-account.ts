import { ACCOUNT_ID, BUCKET_NAME, httpsBase, REGION_NAME, type StorageAccount, type StorageProvider } from "./accounts";

// A Media account from values an app saved (its settings and its opened
// secrets), instead of from the environment (accounts.ts). Pure, and there is
// no limit on how many are built. A problem names the field and what it must
// be, never the value.

export interface AccountField {
  name: string;
  label: string;
  /** Sealed when stored (seal.ts), never in the settings. */
  secret: boolean;
  required: boolean;
  /** An address typed by hand: check that its host is public before any request to it. */
  address: boolean;
}

const field = (name: string, label: string, options: Partial<Omit<AccountField, "name" | "label">> = {}): AccountField => ({ name, label, secret: false, required: true, address: false, ...options });
const BUCKET_KEYS = [field("accessKeyId", "Access key ID", { secret: true }), field("secretAccessKey", "Secret access key", { secret: true })];
const PUBLIC_URL = field("publicUrl", "Public address", { address: true });

/** What each service needs, in the order a form shows it. */
export const ACCOUNT_FIELDS: Readonly<Record<StorageProvider, readonly AccountField[]>> = {
  cloudinary: [field("cloudName", "Cloud name"), field("apiKey", "API key", { secret: true }), field("apiSecret", "API secret", { secret: true })],
  r2: [field("accountId", "Cloudflare account ID"), field("bucket", "Bucket"), PUBLIC_URL, ...BUCKET_KEYS, field("analyticsToken", "Analytics token", { secret: true, required: false })],
  s3: [field("region", "Region"), field("endpoint", "Endpoint", { required: false, address: true }), field("bucket", "Bucket"), PUBLIC_URL, ...BUCKET_KEYS],
};

// Checked before the value is put in a URL path or a header.
const RULES: Readonly<Record<string, { test: (value: string) => boolean; message: string }>> = {
  cloudName: { test: (value) => /^[A-Za-z0-9_-]{1,64}$/.test(value), message: "must be letters, digits, dashes or underscores" },
  accountId: { test: (value) => /^[a-f0-9]{32}$/.test(value), message: "must be the 32-character Cloudflare account ID" },
  region: { test: (value) => REGION_NAME.test(value), message: "must be a region such as us-east-1" },
  bucket: { test: (value) => BUCKET_NAME.test(value), message: "must be a valid bucket name" },
  endpoint: { test: (value) => httpsBase(value) !== null, message: "must be an https address" },
  publicUrl: { test: (value) => httpsBase(value) !== null, message: "must be the https address the files are served from" },
};
const SECRET_RULE = { test: (value: string) => /^[\x21-\x7e]{1,512}$/.test(value), message: "must have no spaces or special characters" };

export interface AccountInput {
  id: string;
  provider: string;
  settings: Readonly<Record<string, string>>;
  /** Opened secret values (seal.ts). */
  secrets: Readonly<Record<string, string>>;
  /** Priority: lower goes first. */
  slot: number;
  capBytes: number | null;
  readOnly: boolean;
}

export interface AccountProblem {
  field: string;
  message: string;
}

export type BuiltAccount = { ok: true; account: StorageAccount } | { ok: false; problems: AccountProblem[] };

const isProvider = (value: string): value is StorageProvider => Object.hasOwn(ACCOUNT_FIELDS, value);

/** The account these values describe, or every field that is wrong. */
export function buildStorageAccount(input: AccountInput): BuiltAccount {
  const { provider } = input;
  if (!isProvider(provider)) return { ok: false, problems: [{ field: "provider", message: "must be cloudinary, r2 or s3" }] };

  const problems: AccountProblem[] = [];
  if (!ACCOUNT_ID.test(input.id)) problems.push({ field: "id", message: "must be 1-32 lowercase letters, digits or dashes" });
  if (input.capBytes !== null && !(Number.isSafeInteger(input.capBytes) && input.capBytes > 0)) problems.push({ field: "capBytes", message: "must be a positive number of bytes" });

  const spec = ACCOUNT_FIELDS[provider];
  const values: Record<string, string> = {};
  for (const { name, secret, required } of spec) {
    const raw: unknown = (secret ? input.secrets : input.settings)[name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) {
      if (required) problems.push({ field: name, message: "is required" });
      continue;
    }
    const rule = secret ? SECRET_RULE : RULES[name];
    if (rule.test(value)) values[name] = value;
    else problems.push({ field: name, message: rule.message });
  }
  for (const [given, secret] of [[input.settings, false], [input.secrets, true]] as const) {
    for (const name of Object.keys(given)) if (!spec.some((each) => each.name === name && each.secret === secret)) problems.push({ field: name, message: "does not belong here" });
  }
  if (problems.length > 0) return { ok: false, problems };

  const base = { id: input.id, slot: input.slot, capBytes: input.capBytes, readOnly: input.readOnly };
  if (provider === "cloudinary") return { ok: true, account: { ...base, provider, cloudName: values.cloudName, apiKey: values.apiKey, apiSecret: values.apiSecret } };
  const region = provider === "r2" ? "auto" : values.region;
  const endpoint =
    provider === "r2" ? `https://${values.accountId}.r2.cloudflarestorage.com` : values.endpoint ? httpsBase(values.endpoint)! : `https://s3.${region}.amazonaws.com`;
  return {
    ok: true,
    account: { ...base, provider, endpoint, region, bucket: values.bucket, accessKeyId: values.accessKeyId, secretAccessKey: values.secretAccessKey, publicUrl: httpsBase(values.publicUrl)! },
  };
}

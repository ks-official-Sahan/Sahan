import { ACCOUNT_FIELDS, type AccountField } from "@sahan-sac/media-kit/build-account";

import type { MediaAccountRefusal } from "@/lib/actions/media-accounts";
import type { ConnectionStep } from "@/lib/media/accounts/connection-test";

// Words, units and form rules of the Accounts page (#200). Pure and safe for
// the browser. No text here ever holds a value a person typed or saved.

/** What the form offers. A service only sets the endpoint and region rules: the stored provider is cloudinary, r2 or s3. */
export const SERVICES = {
  cloudinary: { label: "Cloudinary", provider: "cloudinary" },
  r2: { label: "Cloudflare R2", provider: "r2" },
  aws: { label: "AWS S3", provider: "s3" },
  other: { label: "Other S3-compatible service", provider: "s3" },
} as const;
export type ServiceId = keyof typeof SERVICES;

export function serviceOf(provider: string, settings: Readonly<Record<string, string>> | null): ServiceId {
  if (provider === "s3") return settings?.endpoint ? "other" : "aws";
  return provider === "r2" ? "r2" : "cloudinary";
}

export type FormField = Pick<AccountField, "name" | "label" | "secret" | "required"> & { hint?: string };

const HINTS: Readonly<Record<string, string>> = {
  publicUrl: "The https address the files are served from.",
  analyticsToken: "Shows the storage and operations of the whole Cloudflare account. It needs one permission: Account > Account Analytics > Read.",
};
const CLOUDINARY_URL: FormField = { name: "cloudinaryUrl", label: "Cloudinary address", secret: true, required: false, hint: "cloudinary://key:secret@cloud, from the Cloudinary dashboard. It fills the three fields below." };

/** The fields of a service, in the order the form shows them. */
export function fieldsOf(service: ServiceId): FormField[] {
  const fields: FormField[] = ACCOUNT_FIELDS[SERVICES[service].provider]
    // AWS finds its endpoint from the region; another service has to give one.
    .filter((field) => !(service === "aws" && field.name === "endpoint"))
    .map(({ name, label, secret, required }) => ({
      name,
      label,
      secret,
      required: required || name === "endpoint",
      hint: name === "region" ? (service === "aws" ? "Such as us-east-1." : "What the service tells you to use. Many take us-east-1 or auto.") : HINTS[name],
    }));
  return service === "cloudinary" ? [CLOUDINARY_URL, ...fields] : fields;
}

/** An id made from the name, until a person types their own. */
export const idFrom = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 32)
    .replace(/^-+|-+$/g, "");

/** 1 GB is 1000^3 bytes, as Cloudflare and the caps count it. */
const GB = 1000 ** 3;
export const gigabytes = (bytes: number | null) => (bytes === null ? "" : String(Number((bytes / GB).toFixed(2))));

/** A cap field: blank is no cap, undefined is not a usable number. */
export function readCap(text: string, unit: "GB" | "credits"): number | null | undefined {
  if (!text.trim()) return null;
  const amount = Number(text) * (unit === "GB" ? GB : 1);
  const value = unit === "GB" ? Math.round(amount) : amount;
  return Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

export function sizeText(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  const step = bytes < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log10(bytes) / 3));
  return `${(bytes / 1000 ** step).toLocaleString("en-US", { maximumFractionDigits: step > 1 ? 2 : 0 })} ${units[step]}`;
}

const STEPS: Readonly<Record<ConnectionStep, string>> = {
  write: "a file could not be stored. Check the credentials and the bucket or cloud name",
  read: "the stored file could not be read at its public address. Check that address and that files are public",
  browser: "the browser is not allowed to upload. Add a CORS rule to the bucket that allows PUT from this site",
  delete: "the test file could not be deleted. Let the key delete files",
};
export const stepText = (step: ConnectionStep | null) => (step && STEPS[step]) || "the reason was not kept. Test again";

export const keyProblemText = (problem: "missing" | "short") =>
  `Saving is off: MEDIA_CREDENTIALS_KEY is ${problem === "missing" ? "not set" : "shorter than 32 characters"}. The accounts set in the environment keep working.`;

const count = (amount: number, one: string, many: string) => (amount > 0 ? [`${amount} ${amount === 1 ? one : many}`] : []);

const TEXT: Partial<Record<string, string>> = {
  step_up_cancelled: "Nothing changed: the check was cancelled.",
  session_ended: "Your session ended. Sign in again.",
  not_allowed: "You cannot do that.",
  not_found: "This account no longer exists. Reload the page.",
  typed_mismatch: "That is not the account's name. Type it exactly.",
  unreadable: "The saved credentials cannot be opened with the current key. Enter the full set again.",
  changed: "Someone else changed this account meanwhile. Reload the page and try again.",
  not_saved: "Nothing is saved in that field.",
  invalid: "Something in the form has the wrong shape. Check each field.",
  limited: "Too many measurements. Wait a few minutes.",
};

export interface Refused {
  text: string;
  /** Field name to what is wrong with it. */
  fields?: Record<string, string>;
}

/** What a refused action says, and which fields it is about. */
export function refusalText(failure: MediaAccountRefusal | { ok: false; error: "step_up_cancelled" | "limited" }): Refused {
  switch (failure.error) {
    case "invalid_fields":
      return { text: "Not saved. Check the marked fields.", fields: Object.fromEntries(failure.problems.map(({ field, message }) => [field, `This ${message}.`])) };
    case "address_refused":
      return { text: "Not saved. Check the marked field.", fields: { [failure.field]: "This must be an https address on a public host." } };
    case "secrets_needed":
      return { text: "Not saved. An address changed, so the credentials must be entered again.", fields: Object.fromEntries(failure.fields.map((field) => [field, "Enter this again: the address changed."])) };
    case "id_taken":
      return { text: "Not saved. Choose another id.", fields: { id: "Another account has this id." } };
    case "environment_id":
      return { text: "Not saved. Choose another id.", fields: { id: "An account in the environment has this id. Import that one instead." } };
    case "key_unavailable":
      return { text: keyProblemText(failure.reason) };
    case "in_use": {
      const { files, trashed, avatars, moving } = failure.files;
      const held = [...count(files, "file", "files"), ...count(trashed, "file in the trash", "files in the trash"), ...count(avatars, "feedback avatar", "feedback avatars"), ...count(moving, "file of a move that is not finished or cleaned up", "files of moves that are not finished or cleaned up")].join(", ");
      return { text: `This account id is in use by ${held}.` };
    }
    default:
      return { text: TEXT[failure.error] ?? "Something went wrong. Try again." };
  }
}

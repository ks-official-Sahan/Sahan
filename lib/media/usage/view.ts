import type { StorageAccount, StorageProvider } from "@sahan-sac/media-kit/accounts";
import { evaluateCaps, type CapVerdict } from "@sahan-sac/media-kit/usage";

import type { MediaAccountRow } from "@/lib/data/media-accounts";

import { capsOf, figuresOf, type CapsRow, type MeasureProblem } from "./figures";

// What the media pages show about storage, caps and plans (spec #198, ticket
// #204). Pure: every figure says where it comes from, and one that is not known
// is null with a sentence that says why, never 0.

export type FigureSource = "Reported by provider" | "Recorded here";

export interface Figure {
  value: number | null;
  source: FigureSource;
  /** When the provider gave it; null for what is recorded here. */
  at: Date | null;
  /** Why there is no value. */
  unavailable: string | null;
}
export interface LimitFigure extends Figure {
  limit: number | null;
}
export interface AllowanceFigure extends LimitFigure {
  /** At 95% of the free allowance. A warning only: uploads go on. */
  nearLimit: boolean;
}

export interface AccountUsage {
  id: string;
  name: string;
  provider: string;
  origin: "panel" | "environment";
  /** Recorded storage. */
  recorded: Figure;
  /** Measured storage. */
  measured: Figure;
  /** A long listing that is not finished; the next run goes on with it. */
  listing: { bytes: number; objects: number } | null;
  /** The latest try to measure; `problem` says why it gave no figures. */
  lastTry: { at: Date; problem: string | null } | null;
  storageCapBytes: number | null;
  creditCap: number | null;
  state: CapVerdict["state"];
  reason: CapVerdict["reason"];
  /** The larger of recorded and measured storage, which the caps count. */
  usedBytes: number;
  /** Set when a credit cap cannot be enforced. */
  creditNote: string | null;
  cloudinary: ({ plan: string | null } & Record<"storage" | "bandwidth" | "transformations" | "objects" | "credits", LimitFigure>) | null;
  /** The whole Cloudflare account, not this bucket alone. Operations are since the start of the month (UTC). */
  r2: { storage: AllowanceFigure; classA: AllowanceFigure; classB: AllowanceFigure; unknownOperations: Figure; problem: string | null; note: string } | null;
}

export type UsageRow = CapsRow & Pick<MediaAccountRow, "id" | "name" | "provider" | "hints">;

/** Cloudflare's free monthly allowance (https://developers.cloudflare.com/r2/pricing/). */
export const R2_FREE = { storageBytes: 10 * 1000 ** 3, classA: 1_000_000, classB: 10_000_000 } as const;
const R2_NOTE = "For the whole Cloudflare account, from Cloudflare's analytics. These are not billing figures.";
const IMPORT_FIRST = "Not available until this account is imported into the panel.";
const NOT_YET = "Not measured yet.";

const PROBLEMS: Readonly<Record<MeasureProblem, string>> = {
  quota: "The service says a plan limit is used up.",
  "rate-limited": "The service got too many requests. Try again later.",
  unavailable: "The service did not answer.",
  auth: "The service refused the saved credentials.",
  rejected: "The service refused the request.",
  "not-permitted": "The saved key may not list this bucket.",
  credentials: "The saved credentials cannot be used. Enter them again.",
};

const figure = (value: number | null, source: FigureSource, at: Date | null, unavailable: string): Figure => ({ value, source, at: value === null ? null : at, unavailable: value === null ? unavailable : null });
const reported = (value: number | null, at: Date | null, unavailable: string) => figure(value, "Reported by provider", at, unavailable);

function r2View(usage: { at: string; storage: { bytes: number } | null; operations: { classA: number; classB: number; unknown: number } | null } | null, problem: string | null, missing: string): NonNullable<AccountUsage["r2"]> {
  const at = usage && new Date(usage.at);
  const why = usage ? "Not reported by Cloudflare." : missing;
  const allowance = (value: number | null, limit: number): AllowanceFigure => ({ ...reported(value, at, why), limit, nearLimit: value !== null && value >= limit * 0.95 });
  return {
    storage: allowance(usage?.storage?.bytes ?? null, R2_FREE.storageBytes),
    classA: allowance(usage?.operations?.classA ?? null, R2_FREE.classA),
    classB: allowance(usage?.operations?.classB ?? null, R2_FREE.classB),
    unknownOperations: reported(usage?.operations?.unknown ?? null, at, why),
    problem,
    note: R2_NOTE,
  };
}

function cloudinaryView(plan: NonNullable<NonNullable<ReturnType<typeof figuresOf>["measurement"]>["cloudinary"]> | null, at: Date | null, missing: string): NonNullable<AccountUsage["cloudinary"]> {
  const of = (name: "storage" | "bandwidth" | "transformations" | "objects" | "credits"): LimitFigure => ({
    ...reported(plan?.[name].used ?? null, at, plan ? "Not reported by Cloudinary." : missing),
    limit: plan?.[name].limit ?? null,
  });
  return { plan: plan?.plan ?? null, storage: of("storage"), bandwidth: of("bandwidth"), transformations: of("transformations"), objects: of("objects"), credits: of("credits") };
}

function creditNote(provider: string, plan: { credits: { used: number | null } } | null, creditCap: number | null): string | null {
  if (provider !== "cloudinary") return null;
  if (plan) return plan.credits.used === null ? "Cloudinary reports no credits for this account, so a credit cap cannot be enforced." : null;
  return creditCap === null ? null : "The credit cap is not enforced until this account is measured.";
}

function panelUsage(row: UsageRow, recordedBytes: number): AccountUsage {
  const { id, name, provider, storageCapBytes, creditCap } = row;
  const { measuredBytes, measuredAt, measurement, state: tried } = figuresOf(row);
  const { state, reason, usedBytes } = capsOf(row, recordedBytes);
  const problem = tried?.problem ? PROBLEMS[tried.problem] : null;
  const missing = problem ?? (tried?.listing ? "The first measurement is still running." : NOT_YET);
  const plan = measurement?.cloudinary ?? null;
  const r2Problem = tried?.r2Problem ? PROBLEMS[tried.r2Problem] : null;
  const hasToken = Object.hasOwn(row.hints ?? {}, "analyticsToken");
  return {
    ...{ id, name, provider, origin: "panel", storageCapBytes, creditCap, state, reason, usedBytes },
    recorded: figure(recordedBytes, "Recorded here", null, ""),
    measured: reported(measuredBytes, measuredAt, plan ? "Not reported by Cloudinary." : missing),
    listing: tried?.listing ? { bytes: tried.listing.bytes, objects: tried.listing.objects } : null,
    lastTry: tried && { at: new Date(tried.triedAt), problem },
    creditNote: creditNote(provider, plan, creditCap),
    cloudinary: provider === "cloudinary" ? cloudinaryView(plan, measuredAt, missing) : null,
    r2: provider === "r2" ? r2View(measurement?.r2 ?? null, r2Problem, hasToken ? (r2Problem ?? NOT_YET) : "Add a Cloudflare analytics token to this account to see this.") : null,
  };
}

export type EnvironmentAccount = Pick<StorageAccount, "id" | "capBytes"> & { provider: StorageProvider };

/** An Environment account has no row to keep a measurement on, and no name but its id. */
function environmentUsage({ id, provider, capBytes }: EnvironmentAccount, recordedBytes: number): AccountUsage {
  const { state, reason, usedBytes } = evaluateCaps({ recordedBytes, measuredBytes: null, capBytes, creditsUsed: null, creditCap: null });
  return {
    ...{ id, name: id, provider, origin: "environment", storageCapBytes: capBytes, creditCap: null, state, reason, usedBytes },
    recorded: figure(recordedBytes, "Recorded here", null, ""),
    measured: reported(null, null, IMPORT_FIRST),
    listing: null,
    lastTry: null,
    creditNote: null,
    cloudinary: provider === "cloudinary" ? cloudinaryView(null, null, IMPORT_FIRST) : null,
    r2: provider === "r2" ? r2View(null, null, IMPORT_FIRST) : null,
  };
}

/** Every Media account: the panel's in their order, then the Environment accounts that are not in the panel. */
export function usageView(input: { rows: readonly UsageRow[]; environment: readonly EnvironmentAccount[]; recorded: Readonly<Record<string, number>> }): AccountUsage[] {
  const { rows, environment, recorded } = input;
  const inPanel = new Set(rows.map((row) => row.id));
  return [
    ...rows.map((row) => panelUsage(row, recorded[row.id] ?? 0)),
    ...environment.filter((account) => !inPanel.has(account.id)).map((account) => environmentUsage(account, recorded[account.id] ?? 0)),
  ];
}

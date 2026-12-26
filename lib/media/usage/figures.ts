import { evaluateCaps, type CapVerdict } from "@sahan-sac/media-kit/usage";
import { z } from "zod";

import type { MediaAccountRow } from "@/lib/data/media-accounts";

// The figures kept on a media_accounts row (spec #198, ticket #204), read back
// and checked. Pure, but for the server only: media-kit's /usage signs requests.
// A client component may import the types.
// - measuredBytes, measuredAt: Measured storage, from the last answer.
// - measurement: everything else that answer held.
// - measurementState: the latest try, and where a long listing goes on.

const amount = z.number().nonnegative();
const usageFigure = z.object({ used: amount.nullable(), limit: amount.nullable() });
const text = z.string().nullable();

const measurementSchema = z.object({
  /** What was measured: figures of another cloud or bucket are never shown for this one. */
  target: z.string(),
  /** Files in the bucket; null for Cloudinary, whose count is in its plan figures. */
  objects: amount.nullable(),
  cloudinary: z
    .object({ plan: text, lastUpdated: text, storage: usageFigure, bandwidth: usageFigure, transformations: usageFigure, objects: usageFigure, credits: usageFigure })
    .nullable(),
  /** Account-wide R2 figures, with their own time: they come from another service than the listing. */
  r2: z
    .object({
      at: z.iso.datetime(),
      storage: z.object({ bytes: amount, objects: amount }).nullable(),
      operations: z.object({ classA: amount, classB: amount, free: amount, unknown: amount }).nullable(),
    })
    .nullable(),
});
export type Measurement = z.infer<typeof measurementSchema>;

/** Why a try gave no figures: media-kit's failure kinds, a key that may not list, or credentials that do not open. */
const problem = z.enum(["quota", "rate-limited", "unavailable", "auth", "rejected", "not-permitted", "credentials"]);
export type MeasureProblem = z.infer<typeof problem>;

const stateSchema = z.object({
  target: z.string(),
  triedAt: z.iso.datetime(),
  /** Where the listing goes on; null when it is not partly done. */
  listing: z.object({ continuationToken: z.string().min(1), bytes: amount, objects: amount }).nullable(),
  problem: problem.nullable(),
  r2Problem: problem.nullable(),
});
export type MeasureState = z.infer<typeof stateSchema>;

/** The cloud or bucket a row points at. Its public address does not change what is stored there. */
export function targetOf(settings: Readonly<Record<string, string>> | null): string {
  return ["cloudName", "accountId", "endpoint", "region", "bucket"].map((name) => settings?.[name] ?? "").join("|");
}

export type FiguresRow = Pick<MediaAccountRow, "settings" | "measuredAt" | "measuredBytes" | "measurement" | "measurementState">;

export interface Figures {
  measuredBytes: number | null;
  measuredAt: Date | null;
  measurement: Measurement | null;
  state: MeasureState | null;
}

/** The figures of a row, without any that belong to a cloud or bucket it no longer points at. */
export function figuresOf(row: FiguresRow): Figures {
  const target = targetOf(row.settings);
  const kept = measurementSchema.safeParse(row.measurement).data;
  const tried = stateSchema.safeParse(row.measurementState).data;
  const measurement = kept?.target === target ? kept : null;
  return {
    measuredBytes: measurement ? row.measuredBytes : null,
    measuredAt: measurement ? row.measuredAt : null,
    measurement,
    state: tried?.target === target ? tried : null,
  };
}

export type CapsRow = FiguresRow & Pick<MediaAccountRow, "storageCapBytes" | "creditCap">;

/** How close an account is to its caps, by the larger of Recorded and Measured storage. */
export function capsOf(row: CapsRow, recordedBytes: number, newFileBytes = 0): CapVerdict {
  const { measuredBytes, measurement } = figuresOf(row);
  return evaluateCaps({
    recordedBytes,
    measuredBytes,
    capBytes: row.storageCapBytes,
    creditsUsed: measurement?.cloudinary?.credits.used ?? null,
    creditCap: row.creditCap,
    newFileBytes,
  });
}

/**
 * True when a new file of `sizeBytes` must go to another account. `row` is the
 * panel account's row; without one (an Environment account) only Recorded
 * storage and `capBytes` count.
 */
export function isFullForUpload(input: { row?: CapsRow | null; capBytes: number | null; recordedBytes: number; sizeBytes: number }): boolean {
  const { row, capBytes, recordedBytes, sizeBytes } = input;
  const verdict = row
    ? capsOf(row, recordedBytes, sizeBytes)
    : evaluateCaps({ recordedBytes, measuredBytes: null, capBytes, creditsUsed: null, creditCap: null, newFileBytes: sizeBytes });
  return verdict.state === "full";
}

/** The accounts at a cap for a file of this size, as limits (upload-chain.ts). */
export function overCapAccounts(
  accounts: ReadonlyArray<{ id: string; source: "panel" | "environment"; capBytes: number | null }>,
  rows: ReadonlyMap<string, CapsRow>,
  usedBytes: ReadonlyMap<string, number>,
  sizeBytes: number,
): Record<string, "over-cap"> {
  const full = accounts.filter(({ id, source, capBytes }) =>
    isFullForUpload({ row: source === "panel" ? rows.get(id) : null, capBytes, recordedBytes: usedBytes.get(id) ?? 0, sizeBytes }),
  );
  return Object.fromEntries(full.map(({ id }) => [id, "over-cap" as const]));
}

import { databaseLimitsSchema, type DatabaseLimits, type FallbackArea } from "@/lib/settings/schema";

// Reads the "Database limits" form (components/admin/settings/DatabaseLimitsForm).
// Pure, so it is tested without a session. Inputs are named by their path in
// the setting ("compute.stopPercent"), and so are the messages sent back.

export const FALLBACK_AREAS = ["chat", "forms", "email", "jobs", "feeds", "pages"] as const satisfies readonly FallbackArea[];

export type DatabaseLimitsFormResult = { ok: true; value: DatabaseLimits } | { ok: false; fieldErrors: Record<string, string> };

export function parseDatabaseLimitsForm(formData: FormData): DatabaseLimitsFormResult {
  const on = (name: string) => formData.get(name) === "on";
  // Number("") is 0: an empty field is an error instead.
  const number = (name: string) => Number(String(formData.get(name) ?? "").trim() || NaN);
  const usage = (key: "compute" | "transfer") => ({
    enabled: on(`${key}.enabled`),
    savePercent: number(`${key}.savePercent`),
    stopPercent: number(`${key}.stopPercent`),
  });

  const parsed = databaseLimitsSchema.safeParse({
    compute: usage("compute"),
    transfer: usage("transfer"),
    storage: { enabled: on("storage.enabled"), warnPercent: number("storage.warnPercent") },
    pace: on("pace"),
    fallbacks: Object.fromEntries(FALLBACK_AREAS.map((area) => [area, on(`fallbacks.${area}`)])),
  });
  if (parsed.success) return { ok: true, value: parsed.data };

  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) fieldErrors[issue.path.join(".")] ??= issue.message;
  return { ok: false, fieldErrors };
}

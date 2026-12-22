import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { providerOn, type AiConfig } from "@sahan-sac/ai-core/config";
import type { AiEnv } from "@sahan-sac/ai-core/env";
import { INCIDENT_AFTER } from "@sahan-sac/ai-core/incidents";

// What the AI pages show (#144). Incidents are filtered here, with the environment and the
// saved configuration the page already loads, so no extra query is needed.

/** Only incidents of a Provider that is configured and switched on now. A removed or switched-off one is not "failing now". */
export function liveIncidents<T extends { providerId: string }>(incidents: readonly T[], env: AiEnv, config: AiConfig): T[] {
  return incidents.filter((incident) => {
    const adapter = BUILTIN_ADAPTERS.find((each) => each.id === incident.providerId);
    return adapter !== undefined && adapter.missing(env).length === 0 && providerOn(config, incident.providerId);
  });
}

// The words an open Provider incident is shown with. Plain text, never colour alone.
export function incidentSummary(startedAt: Date, lastError: string | null): string {
  const when = `${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return `Failing since ${when}: ${INCIDENT_AFTER} failures in a row${lastError ? `, last error ${lastError}` : ""}. Requests still try it, and a failure moves on to the next provider. The incident ends at its next success.`;
}

/** The last scheduled check of one integration, in words. */
export function scheduledText(result: { failures: number; checkedAt: Date | null } | undefined): string {
  if (!result || !result.checkedAt) return "Not checked by the schedule yet.";
  const when = `${result.checkedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return result.failures === 0 ? `Last scheduled check passed, ${when}.` : `Last scheduled check failed, ${result.failures} in a row, ${when}.`;
}

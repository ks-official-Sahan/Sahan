import { INCIDENT_AFTER } from "@sahan-sac/ai-core/incidents";

// The words an open Provider incident is shown with. Plain text, never colour alone.
export function incidentSummary(startedAt: Date, lastError: string | null): string {
  const when = `${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return `Failing since ${when}: ${INCIDENT_AFTER} failures in a row${lastError ? `, last error ${lastError}` : ""}. Requests still try it, and a failure moves on to the next provider. The incident ends at its next success.`;
}

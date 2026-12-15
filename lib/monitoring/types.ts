export const MONITOR_KINDS = ["HTTP", "TCP", "DNS", "VERCEL", "GITHUB_ACTIONS"] as const;
export type MonitorKind = (typeof MONITOR_KINDS)[number];

export interface CheckResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  // Deploy or run still in progress. Neither a pass nor a fail for state purposes.
  pending?: boolean;
  /** Final response headers of an HTTP check that got a response. */
  headers?: Headers;
}

export const MAX_MESSAGE = 200;

export function clip(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);
}

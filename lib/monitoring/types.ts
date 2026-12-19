export const MONITOR_KINDS = ["HTTP", "TCP", "DNS", "VERCEL", "GITHUB_ACTIONS"] as const;
export type MonitorKind = (typeof MONITOR_KINDS)[number];

export interface CheckResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  // Deploy or run still in progress. Neither a pass nor a fail for state purposes.
  pending?: boolean;
  /** Final response headers of a passing HTTP check (a bot wall's or error page's headers say nothing about the real site). */
  headers?: Headers;
}

/** A pass runs 16 Checks at a time, up to 10 s each, inside a 60 s route: about 96 fit, so 80 leaves room. */
export const MAX_ENABLED_MONITORS = 80;

export const MAX_MESSAGE = 200;

export function clip(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);
}

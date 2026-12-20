export type MonitorKindValue = "HTTP" | "TCP" | "DNS" | "VERCEL" | "GITHUB_ACTIONS";
export type MonitorStatusValue = "UP" | "DOWN" | "UNKNOWN";

export interface ProductRecord {
  id: string;
  name: string;
  slug: string;
  workId: string | null;
  notes: string | null;
}

export interface MonitorRecord {
  id: string;
  productId: string;
  kind: MonitorKindValue;
  name: string;
  enabled: boolean;
  config: unknown;
  status: MonitorStatusValue;
  consecutiveFailures: number;
  lastCheckedAt: Date | null;
}

/** One enabled Monitor with the Product it belongs to, as the runner needs it. */
export interface RunnableMonitor extends MonitorRecord {
  productName: string;
  productSlug: string;
}

export interface NewCheck {
  monitorId: string;
  at: Date;
  ok: boolean;
  latencyMs: number | null;
  message: string;
}

/** Per-Monitor figures for the list page, all computed in SQL. */
export interface MonitorStats {
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
  latencyMs: number | null;
  lastMessage: string | null;
  lastOk: boolean | null;
  openIncidents: number;
  /** Hourly average latency over the last 24 hours, oldest first. */
  sparkline: number[];
}

/** One Incident with the Monitor and Product it belongs to, for history lists. */
export interface IncidentRow {
  id: string;
  monitorId: string;
  monitorName: string;
  productId: string;
  productName: string;
  startedAt: Date;
  /** Null while the Incident is still open. */
  endedAt: Date | null;
  lastMessage: string;
}

export interface ProductWithMonitors extends ProductRecord {
  /** false when the linked Work has its live preview switched off. A Product with no Work keeps it. */
  livePreview: boolean;
  monitors: Array<MonitorRecord & MonitorStats>;
}

export interface MonitorRepo {
  listProducts(now: Date): Promise<ProductWithMonitors[]>;
  /** One Product with its Monitors and stats, or null when it does not exist. */
  getProduct(id: string, now: Date): Promise<ProductWithMonitors | null>;
  /** Up to `take` Incidents, optionally for one Product: ongoing first (newest first), then resolved (most recently resolved first). */
  listIncidents(scope: { productId?: string; take: number }): Promise<IncidentRow[]>;
  findProduct(id: string): Promise<ProductRecord | null>;
  /** Slugs in use that start with `prefix`: what a generated slug must avoid. */
  productSlugsStartingWith(prefix: string): Promise<string[]>;
  createProduct(data: Omit<ProductRecord, "id">): Promise<ProductRecord>;
  updateProduct(id: string, data: Partial<Omit<ProductRecord, "id">>): Promise<ProductRecord>;
  deleteProduct(id: string): Promise<boolean>;
  findMonitor(id: string): Promise<MonitorRecord | null>;
  createMonitor(data: Omit<MonitorRecord, "id" | "status" | "consecutiveFailures" | "lastCheckedAt">): Promise<MonitorRecord>;
  updateMonitor(id: string, data: Partial<Pick<MonitorRecord, "name" | "enabled" | "config" | "kind">>): Promise<MonitorRecord>;
  deleteMonitor(id: string): Promise<boolean>;
  /** Monitors with enabled = true, as one count (no rows loaded). */
  countEnabled(): Promise<number>;

  /** Enabled monitors in one query. Scope: one Monitor, one Product, or all when neither is given. */
  listRunnable(scope: { monitorId?: string; productId?: string }): Promise<RunnableMonitor[]>;
  createChecks(rows: NewCheck[]): Promise<void>;
  /** Writes the new state only if the Monitor still holds the state the run read. Returns false otherwise. */
  setState(
    id: string,
    expected: { status: MonitorStatusValue; consecutiveFailures: number },
    next: { status: MonitorStatusValue; consecutiveFailures: number; lastCheckedAt: Date }
  ): Promise<boolean>;
  openIncident(monitorId: string, startedAt: Date, lastMessage: string): Promise<void>;
  /** Closes the open Incident of a Monitor, if any. */
  closeIncident(monitorId: string, endedAt: Date, lastMessage: string): Promise<void>;
  /** Deletes up to `take` Checks older than `before`. Returns how many were deleted. */
  pruneChecks(before: Date, take: number): Promise<number>;
  /** Deletes up to `take` closed Incidents that ended before `before`. */
  pruneIncidents(before: Date, take: number): Promise<number>;
}

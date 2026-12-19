import type { MonitorRecord, MonitorStats, ProductWithMonitors } from "@/lib/data/monitoring";

type Row = Pick<MonitorRecord, "status" | "enabled" | "lastCheckedAt" | "config" | "kind"> & Pick<MonitorStats, "uptime24h" | "latencyMs" | "openIncidents">;

/** A Product's roll-up: the worst status of its enabled Monitors wins. */
export type Health = { state: "down" | "unknown"; count: number } | { state: "up" } | { state: "empty" };

export function productHealth(monitors: Row[]): Health {
  const live = monitors.filter((m) => m.enabled);
  if (live.length === 0) return { state: "empty" };
  const down = live.filter((m) => m.status === "DOWN").length;
  if (down > 0) return { state: "down", count: down };
  const unknown = live.filter((m) => m.status === "UNKNOWN").length;
  if (unknown > 0) return { state: "unknown", count: unknown };
  return { state: "up" };
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const min = (values: number[]) => (values.length ? Math.min(...values) : null);

/** Figures for one Product card: counts over enabled Monitors, the worst 24h uptime, the mean latency and the latest Check. */
export function productFigures(monitors: Row[]) {
  const live = monitors.filter((m) => m.enabled);
  const checked = live.map((m) => m.lastCheckedAt?.getTime() ?? 0).filter(Boolean);
  return {
    total: live.length,
    up: live.filter((m) => m.status === "UP").length,
    worstUptime24h: min(live.flatMap((m) => (m.uptime24h === null ? [] : [m.uptime24h]))),
    meanLatencyMs: mean(live.flatMap((m) => (m.latencyMs === null ? [] : [m.latencyMs]))),
    openIncidents: live.reduce((sum, m) => sum + m.openIncidents, 0),
    lastCheckedAt: checked.length ? new Date(Math.max(...checked)) : null,
  };
}

/** Headline figures across every Product, for the dashboard strip and the admin home tile. */
export function fleetSummary(products: Array<Pick<ProductWithMonitors, "monitors">>) {
  const all = products.flatMap((p) => p.monitors);
  const figures = productFigures(all);
  return {
    products: products.length,
    monitors: figures.total,
    up: figures.up,
    down: all.filter((m) => m.enabled && m.status === "DOWN").length,
    openIncidents: figures.openIncidents,
    meanUptime24h: mean(all.flatMap((m) => (m.enabled && m.uptime24h !== null ? [m.uptime24h] : []))),
  };
}

/** The https address of an HTTP Monitor, the only kind a browser can show; null for every other kind or a plain-http URL. */
export function previewUrl(monitor: Pick<MonitorRecord, "kind" | "config">): string | null {
  if (monitor.kind !== "HTTP") return null;
  const url = (monitor.config as { url?: unknown } | null)?.url;
  if (typeof url !== "string") return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** "3h 12m", "45m", "under a minute": how long an Incident lasted, or has lasted so far. */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "under a minute";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  return `${rest}m`;
}

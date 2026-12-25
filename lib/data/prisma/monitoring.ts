import { Prisma } from "@prisma/client";

import type {
  IncidentRow,
  MonitorRecord,
  MonitorRepo,
  MonitorStats,
  ProductWithMonitors,
  RunnableMonitor,
} from "../monitoring";
import type { DbClient } from "./client";
import { table } from "./raw";

const MONITOR = {
  id: true,
  productId: true,
  kind: true,
  name: true,
  enabled: true,
  config: true,
  status: true,
  consecutiveFailures: true,
  lastCheckedAt: true,
} as const;

const PRODUCT = { id: true, name: true, slug: true, workId: true, notes: true } as const;

const DAY = 24 * 60 * 60 * 1000;

function emptyStats(): MonitorStats {
  return { uptime24h: null, uptime7d: null, uptime30d: null, latencyMs: null, lastMessage: null, lastOk: null, openIncidents: 0, sparkline: [] };
}

/** Products matching `where`, each Monitor joined with its stats. One stats pass for every Monitor: no per-row queries. */
async function productsWithStats(client: DbClient, where: { id?: string }, now: Date): Promise<ProductWithMonitors[]> {
  const products = await client.product.findMany({
    where,
    orderBy: { name: "asc" },
    select: { ...PRODUCT, work: { select: { livePreview: true } }, monitors: { orderBy: { createdAt: "asc" }, select: MONITOR } },
  });
  const ids = products.flatMap((product) => product.monitors.map((monitor) => monitor.id));
  const stats = await statsFor(client, ids, now);

  return products.map(({ work, ...product }): ProductWithMonitors => ({
    ...product,
    livePreview: work?.livePreview ?? true,
    monitors: product.monitors.map((monitor) => ({
      ...(monitor as MonitorRecord),
      ...(stats.get(monitor.id) ?? emptyStats()),
    })),
  }));
}

export function monitorRepo(client: DbClient): MonitorRepo {
  return {
    listProducts(now) {
      return productsWithStats(client, {}, now);
    },
    async getProduct(id, now) {
      const [product] = await productsWithStats(client, { id }, now);
      return product ?? null;
    },
    async listIncidents({ productId, take }) {
      const scope = productId ? { monitor: { productId } } : {};
      const select = {
        id: true,
        monitorId: true,
        startedAt: true,
        endedAt: true,
        lastMessage: true,
        monitor: { select: { name: true, product: { select: { id: true, name: true } } } },
      } as const;
      // One statement (one snapshot): ongoing Incidents lead however old (endedAt null sorts first), then the most recently resolved.
      const rows = await client.monitorIncident.findMany({
        where: scope,
        orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { startedAt: "desc" }],
        take,
        select,
      });
      return rows.map(({ monitor, ...row }): IncidentRow => ({ ...row, monitorName: monitor.name, productId: monitor.product.id, productName: monitor.product.name }));
    },
    findProduct(id) {
      return client.product.findUnique({ where: { id }, select: PRODUCT });
    },
    async productSlugsStartingWith(prefix) {
      const rows = await client.product.findMany({ where: { slug: { startsWith: prefix } }, select: { slug: true } });
      return rows.map((row) => row.slug);
    },
    createProduct(data) {
      return client.product.create({ data, select: PRODUCT });
    },
    updateProduct(id, data) {
      return client.product.update({ where: { id }, data, select: PRODUCT });
    },
    async deleteProduct(id) {
      const { count } = await client.product.deleteMany({ where: { id } });
      return count === 1;
    },
    findMonitor(id) {
      return client.monitor.findUnique({ where: { id }, select: MONITOR }) as Promise<MonitorRecord | null>;
    },
    createMonitor(data) {
      return client.monitor.create({
        data: { ...data, config: data.config as Prisma.InputJsonValue },
        select: MONITOR,
      }) as Promise<MonitorRecord>;
    },
    updateMonitor(id, data) {
      return client.monitor.update({
        where: { id },
        data: { ...data, config: data.config === undefined ? undefined : (data.config as Prisma.InputJsonValue) },
        select: MONITOR,
      }) as Promise<MonitorRecord>;
    },
    async deleteMonitor(id) {
      const { count } = await client.monitor.deleteMany({ where: { id } });
      return count === 1;
    },
    countEnabled() {
      return client.monitor.count({ where: { enabled: true } });
    },
    async listRunnable(scope) {
      const rows = await client.monitor.findMany({
        where: {
          enabled: true,
          ...(scope.monitorId ? { id: scope.monitorId } : {}),
          ...(scope.productId ? { productId: scope.productId } : {}),
        },
        orderBy: { createdAt: "asc" },
        select: { ...MONITOR, product: { select: { name: true, slug: true } } },
      });
      return rows.map(({ product, ...monitor }): RunnableMonitor => ({
        ...(monitor as MonitorRecord),
        productName: product.name,
        productSlug: product.slug,
      }));
    },
    async createChecks(rows) {
      if (rows.length === 0) return;
      await client.monitorCheck.createMany({ data: rows });
    },
    async setState(id, expected, next) {
      const { count } = await client.monitor.updateMany({
        where: { id, status: expected.status, consecutiveFailures: expected.consecutiveFailures },
        data: next,
      });
      return count === 1;
    },
    async openIncident(monitorId, startedAt, lastMessage) {
      await client.monitorIncident.create({ data: { monitorId, startedAt, lastMessage } });
    },
    async closeIncident(monitorId, endedAt, lastMessage) {
      await client.monitorIncident.updateMany({ where: { monitorId, endedAt: null }, data: { endedAt, lastMessage } });
    },
    async pruneChecks(before, take) {
      const rows = await client.monitorCheck.findMany({ where: { at: { lt: before } }, orderBy: { at: "asc" }, take, select: { id: true } });
      if (rows.length === 0) return 0;
      const { count } = await client.monitorCheck.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
      return count;
    },
    async pruneIncidents(before, take) {
      const rows = await client.monitorIncident.findMany({
        where: { endedAt: { lt: before } },
        orderBy: { endedAt: "asc" },
        take,
        select: { id: true },
      });
      if (rows.length === 0) return 0;
      const { count } = await client.monitorIncident.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
      return count;
    },
  };
}

/**
 * Uptime, latency and sparkline for every Monitor in `ids`, in four statements
 * regardless of how many Monitors there are (no per-row queries).
 */
async function statsFor(client: DbClient, ids: string[], now: Date): Promise<Map<string, MonitorStats>> {
  const out = new Map<string, MonitorStats>();
  if (ids.length === 0) return out;
  for (const id of ids) out.set(id, emptyStats());

  const d1 = new Date(now.getTime() - DAY);
  const d7 = new Date(now.getTime() - 7 * DAY);
  const d30 = new Date(now.getTime() - 30 * DAY);
  const checks = table("monitor_checks");
  const inIds = Prisma.join(ids);

  // The four reads are independent, so they run together. Safe only outside an interactive transaction.
  const [uptime, hourly, latest, open] = await Promise.all([
    client.$queryRaw<Array<{ monitorId: string; u24: number | null; u7: number | null; u30: number | null }>>`
      SELECT "monitorId",
        100.0 * COUNT(*) FILTER (WHERE "at" >= ${d1} AND ok) / NULLIF(COUNT(*) FILTER (WHERE "at" >= ${d1}), 0) AS u24,
        100.0 * COUNT(*) FILTER (WHERE "at" >= ${d7} AND ok) / NULLIF(COUNT(*) FILTER (WHERE "at" >= ${d7}), 0) AS u7,
        100.0 * COUNT(*) FILTER (WHERE ok) / NULLIF(COUNT(*), 0) AS u30
      FROM ${checks}
      WHERE "monitorId" IN (${inIds}) AND "at" >= ${d30}
      GROUP BY "monitorId"`,
    client.$queryRaw<Array<{ monitorId: string; avg: number }>>`
      SELECT "monitorId", AVG("latencyMs")::float8 AS avg
      FROM ${checks}
      WHERE "monitorId" IN (${inIds}) AND "at" >= ${d1} AND "latencyMs" IS NOT NULL
      GROUP BY "monitorId", date_trunc('hour', "at")
      ORDER BY "monitorId", date_trunc('hour', "at")`,
    client.$queryRaw<Array<{ monitorId: string; ok: boolean; latencyMs: number | null; message: string }>>`
      SELECT wanted.id AS "monitorId", newest.ok, newest."latencyMs", newest.message
      FROM unnest(${ids}::text[]) AS wanted(id)
      CROSS JOIN LATERAL (
        SELECT ok, "latencyMs", message FROM ${checks}
        WHERE "monitorId" = wanted.id
        ORDER BY "at" DESC
        LIMIT 1
      ) AS newest`,
    client.monitorIncident.groupBy({
      by: ["monitorId"],
      where: { monitorId: { in: ids }, endedAt: null },
      _count: { _all: true },
    }),
  ]);

  for (const row of uptime) {
    const stats = out.get(row.monitorId);
    if (!stats) continue;
    stats.uptime24h = row.u24 === null ? null : Number(row.u24);
    stats.uptime7d = row.u7 === null ? null : Number(row.u7);
    stats.uptime30d = row.u30 === null ? null : Number(row.u30);
  }

  for (const row of hourly) out.get(row.monitorId)?.sparkline.push(Math.round(Number(row.avg)));

  for (const row of latest) {
    const stats = out.get(row.monitorId);
    if (!stats) continue;
    stats.lastOk = row.ok;
    stats.latencyMs = row.latencyMs;
    stats.lastMessage = row.message;
  }

  for (const row of open) {
    const stats = out.get(row.monitorId);
    if (stats) stats.openIncidents = row._count._all;
  }

  return out;
}

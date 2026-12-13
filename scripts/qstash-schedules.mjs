#!/usr/bin/env node
// Keeps the Upstash QStash schedules that drive /api/cron/* in sync with this
// file. Runs as the last step of a production build (after `next build`
// succeeds), so a deploy creates, updates and removes schedules by itself,
// and a rotated CRON_SECRET reaches QStash on the next deploy. Replaces
// Vercel Cron (vercel.json has no `crons`). Also runnable by hand:
// `pnpm qstash:schedules`.
//
// When it runs (same rules as migrate-on-build):
//   QSTASH_TOKEN unset          never.
//   QSTASH_SYNC=false           never; QSTASH_SYNC=true always.
//   unset, on Vercel            only when VERCEL_ENV=production.
//   unset, anywhere else        never, so local and CI builds stay offline.
//
// What it does: upserts each schedule below under a fixed id (no duplicates),
// then deletes any other schedule that targets /api/cron/* on this site, such
// as one made by hand in the console or a job removed from this list.
// Destination: first SITE_URLS entry, else VERCEL_PROJECT_PRODUCTION_URL.
// A failure warns and never fails the build: the old schedules keep running.
//
// Free plan budget: 288 monitor runs + 5 daily jobs = ~293 messages a day of 1,000.

import { pathToFileURL } from "node:url";

export const SCHEDULES = [
  { id: "sahan-monitors", path: "/api/cron/monitors", cron: "*/5 * * * *", retries: 0 },
  { id: "sahan-blog-publish", path: "/api/cron/blog-publish", cron: "0 2 * * *", retries: 2 },
  { id: "sahan-session-cleanup", path: "/api/cron/session-cleanup", cron: "5 2 * * *", retries: 2 },
  { id: "sahan-audit-prune", path: "/api/cron/audit-prune", cron: "10 2 * * *", retries: 2 },
  { id: "sahan-sign-in-links", path: "/api/cron/sign-in-links", cron: "15 2 * * *", retries: 2 },
  { id: "sahan-backup", path: "/api/cron/backup", cron: "20 2 * * *", retries: 2 },
];

const TRUE = new Set(["1", "true", "yes", "on"]);
const FALSE = new Set(["0", "false", "no", "off"]);
const TAG = "[qstash-schedules]";

/** Whether this run should sync, and why. */
export function decide(env) {
  if (!env.QSTASH_TOKEN?.trim()) return { run: false, reason: "QSTASH_TOKEN is not set" };
  const flag = env.QSTASH_SYNC?.trim().toLowerCase();
  if (flag && FALSE.has(flag)) return { run: false, reason: "QSTASH_SYNC is off" };
  if (flag && TRUE.has(flag)) return { run: true, reason: "QSTASH_SYNC is on" };
  if (env.VERCEL === "1") {
    return env.VERCEL_ENV === "production"
      ? { run: true, reason: "Vercel production build" }
      : { run: false, reason: `Vercel ${env.VERCEL_ENV || "unknown"} build` };
  }
  return { run: false, reason: "not a production build (set QSTASH_SYNC=true to opt in)" };
}

/** The https origin QStash calls, or an error message. */
export function siteOrigin(env) {
  const raw = env.SITE_URLS?.split(/[\s,]+/).find(Boolean) || env.SITE_URL?.trim() || env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (!raw) return { error: "no SITE_URLS or VERCEL_PROJECT_PRODUCTION_URL" };
  let url;
  try {
    url = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: `invalid site URL "${raw}"` };
  }
  // The CRON_SECRET header is forwarded to this URL; never over plain http.
  if (url.protocol !== "https:") return { error: "site URL must be https" };
  return { origin: url.origin };
}

/** Schedules to delete: ours by id prefix, or aimed at this site's /api/cron/*, that the list no longer names. */
export function stale(existing, origin) {
  const keep = new Set(SCHEDULES.map((s) => s.id));
  return existing.filter((s) => {
    if (keep.has(s.scheduleId)) return false;
    if (s.scheduleId?.startsWith("sahan-")) return true;
    try {
      const url = new URL(s.destination);
      return url.origin === origin && url.pathname.startsWith("/api/cron/");
    } catch {
      return false;
    }
  });
}

async function call(api, token, path, init = {}) {
  const res = await fetch(`${api}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path.split("/").slice(0, 3).join("/")}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

export async function sync(env, log = console) {
  const decision = decide(env);
  if (!decision.run) {
    log.log(`${TAG} skipped: ${decision.reason}`);
    return true;
  }
  const secret = env.CRON_SECRET?.trim();
  const site = siteOrigin(env);
  if (!secret || site.error) {
    log.warn(`${TAG} skipped: ${secret ? site.error : "CRON_SECRET is not set"}`);
    return false;
  }
  const token = env.QSTASH_TOKEN.trim();
  const api = (env.QSTASH_URL?.trim() || "https://qstash.upstash.io").replace(/\/+$/, "");
  let ok = true;
  for (const s of SCHEDULES) {
    try {
      await call(api, token, `/v2/schedules/${site.origin}${s.path}`, {
        method: "POST",
        headers: {
          "Upstash-Schedule-Id": s.id,
          "Upstash-Cron": s.cron,
          "Upstash-Retries": String(s.retries),
          "Upstash-Forward-Authorization": `Bearer ${secret}`,
        },
      });
      log.log(`${TAG} ok ${s.id} ${s.cron} ${site.origin}${s.path}`);
    } catch (error) {
      ok = false;
      log.warn(`${TAG} ${s.id} failed: ${error.message}`);
    }
  }
  // Only prune once every upsert landed, so a half-failed run never leaves a job unscheduled.
  if (!ok) return false;
  try {
    const existing = await (await call(api, token, "/v2/schedules")).json();
    for (const s of stale(existing, site.origin)) {
      await call(api, token, `/v2/schedules/${encodeURIComponent(s.scheduleId)}`, { method: "DELETE" });
      log.log(`${TAG} removed ${s.scheduleId} ${s.destination}`);
    }
  } catch (error) {
    log.warn(`${TAG} cleanup failed: ${error.message}`);
    return false;
  }
  log.log(`${TAG} ${decision.reason}: ${SCHEDULES.length} schedules in sync`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const strict = process.argv.includes("--strict");
  if (strict && !process.env.QSTASH_TOKEN?.trim()) {
    console.error(`${TAG} QSTASH_TOKEN is not set`);
    process.exit(1);
  }
  sync(process.env).then((ok) => process.exit(ok || !strict ? 0 : 1));
}

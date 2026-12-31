#!/usr/bin/env node
// Keeps the Upstash QStash schedules that drive /api/cron/* in sync with this
// file. Runs as the last step of a production build (after `next build`
// succeeds), so a deploy creates, updates and removes schedules by itself,
// and a rotated CRON_SECRET reaches QStash on the next deploy. The one Vercel
// Cron entry in vercel.json (/api/cron/catch-up, daily) runs what these missed. Also runnable by hand:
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
// Destination: the first reachable https host among SITE_URLS, SITE_URL,
// VERCEL_PROJECT_PRODUCTION_URL and the site's default domains, where
// "reachable" means GET /api/cron/monitors answers 401 itself (the live app,
// no redirect, no dead DNS). The live deployment answers, not this build.
// shortcut: picked once per deploy; if that host later dies, jobs stop until
// the next deploy. Prefer a *.vercel.app host first in SITE_URLS to rule it out.
// A failure warns and never fails the build: the old schedules keep running.
//
// QStash only sends the request: the work itself still runs on Vercel and costs its Active CPU.
//
// The monitors job sets how often the database wakes: Neon sleeps after five idle minutes,
// so every run costs over five minutes of compute.
//
// Two routes have no schedule: the monitors job publishes due posts (blog-publish), and
// audit-prune cleans up sessions (session-cleanup). Both stay for "Run now" and Docker.
//
// The hourly watchdog runs in GitHub Actions (.github/workflows/watchdog.yml). GitHub starts
// its own schedule late or not at all, so QStash starts it through GitHub's API.
//
// Free plan budget: 48 monitor runs + 24 watchdog starts + 7 daily jobs + 1 weekly job =
// 80 messages on its day, 118 when every retry is used. blog-topics is 3 of those (1 run, 2 retries). A topic it
// starts sends its own step messages on top: at most 31 a day, 124 with every
// retry (lib/blog/topics/schedule.ts). DAILY_MESSAGE_CAP keeps the list under the plan's limit:
// a list that could pass it is refused, here and in the unit test.

import { pathToFileURL } from "node:url";

export const SCHEDULES = [
  { id: "sahan-monitors", path: "/api/cron/monitors", cron: "*/30 * * * *", retries: 0 },
  { id: "sahan-audit-prune", path: "/api/cron/audit-prune", cron: "10 2 * * *", retries: 2 },
  { id: "sahan-sign-in-links", path: "/api/cron/sign-in-links", cron: "15 2 * * *", retries: 2 },
  { id: "sahan-backup", path: "/api/cron/backup", cron: "20 2 * * *", retries: 2 },
  { id: "sahan-link-health", path: "/api/cron/link-health", cron: "25 2 * * *", retries: 1 },
  { id: "sahan-token-expiry", path: "/api/cron/token-expiry", cron: "30 2 * * *", retries: 2 },
  { id: "sahan-blog-topics", path: "/api/cron/blog-topics", cron: "35 2 * * *", retries: 2 },
  { id: "sahan-draft-answers", path: "/api/cron/draft-answers", cron: "40 2 * * 1", retries: 2 },
  // After the other daily jobs, while the database is still awake.
  { id: "sahan-standby", path: "/api/cron/standby", cron: "45 2 * * *", retries: 1 },
];

/** Starts the watchdog workflow. Half an hour from the workflow's own schedule, which stays as the fallback. */
export const WATCHDOG = {
  id: "sahan-watchdog",
  url: "https://api.github.com/repos/ks-official-Sahan/Sahan/actions/workflows/watchdog.yml/dispatches",
  cron: "47 * * * *",
  retries: 1,
};

/** Most QStash messages a day this list may cost, retries included. Under the free plan's daily limit, with room. */
export const DAILY_MESSAGE_CAP = 950;

// How many values a cron field matches: a star, a star with a step, a comma list or one number.
function fieldCount(field, size) {
  if (field === "*") return size;
  if (field.startsWith("*/")) return Math.ceil(size / Number(field.slice(2)));
  return field.split(",").length;
}

/** Worst-case messages a day: every run, and every retry of every run. A weekly job counts as if it ran every day. Throws on a cron form it cannot count. */
export function dailyMessages(schedules) {
  return schedules.reduce((total, { cron, retries }) => {
    const [minute, hour, ...days] = cron.split(" ");
    if (!/^\* \* (\*|[0-6])$/.test(days.join(" ")) || !/^(\*|\*\/\d+|\d+(,\d+)*)$/.test(minute) || !/^(\*|\*\/\d+|\d+(,\d+)*)$/.test(hour)) {
      throw new Error(`cannot count cron "${cron}"`);
    }
    return total + fieldCount(minute, 60) * fieldCount(hour, 24) * (1 + retries);
  }, 0);
}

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

/** Keep in step with DEFAULT_SITE_URLS in lib/site/active-url.ts (a test checks). */
export const DEFAULT_ORIGINS = [
  "https://sahansachintha.com",
  "https://sahansachintha.vercel.app",
  "https://sahansac.vercel.app",
  "https://sahans.vercel.app",
];

/** Candidate https origins, in preference order, without duplicates. */
export function candidateOrigins(env) {
  const raw = [
    ...(env.SITE_URLS?.split(/[\s,]+/) ?? []),
    env.SITE_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    ...DEFAULT_ORIGINS,
  ];
  const out = [];
  for (const value of raw) {
    const text = value?.trim();
    if (!text) continue;
    try {
      const url = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`);
      // The CRON_SECRET header is forwarded there; never over plain http.
      if (url.protocol === "https:" && !out.includes(url.origin)) out.push(url.origin);
    } catch {
      // Not a URL; skip it.
    }
  }
  return out;
}

/** The first candidate whose cron route answers 401 itself, or an error message. */
export async function pickOrigin(env, fetchImpl = fetch) {
  for (const origin of candidateOrigins(env)) {
    const status = await fetchImpl(`${origin}/api/cron/monitors`, { redirect: "manual", signal: AbortSignal.timeout(8_000) })
      .then((res) => res.status)
      .catch(() => 0);
    if (status === 401) return { origin };
  }
  return { error: "no site host answered /api/cron/monitors with 401" };
}

/** Schedules to delete: ours by id prefix, or aimed at this site's /api/cron/*, that the list no longer names. */
export function stale(existing, origin) {
  // The watchdog stays even when this build has no token to renew it with.
  const keep = new Set([...SCHEDULES, WATCHDOG].map((s) => s.id));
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
  const daily = dailyMessages([...SCHEDULES, WATCHDOG]);
  if (daily > DAILY_MESSAGE_CAP) {
    log.warn(`${TAG} skipped: the schedules could cost ${daily} messages a day, over the cap of ${DAILY_MESSAGE_CAP}`);
    return false;
  }
  const secret = env.CRON_SECRET?.trim();
  const site = await pickOrigin(env);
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
  const dispatchToken = env.GITHUB_DISPATCH_TOKEN?.trim();
  if (dispatchToken) {
    try {
      await call(api, token, `/v2/schedules/${WATCHDOG.url}`, {
        method: "POST",
        headers: {
          "Upstash-Schedule-Id": WATCHDOG.id,
          "Upstash-Cron": WATCHDOG.cron,
          "Upstash-Retries": String(WATCHDOG.retries),
          "Upstash-Forward-Authorization": `Bearer ${dispatchToken}`,
          "Upstash-Forward-Accept": "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "master" }),
      });
      log.log(`${TAG} ok ${WATCHDOG.id} ${WATCHDOG.cron}`);
    } catch (error) {
      ok = false;
      log.warn(`${TAG} ${WATCHDOG.id} failed: ${error.message}`);
    }
  } else {
    log.log(`${TAG} ${WATCHDOG.id} not synced: GITHUB_DISPATCH_TOKEN is not set`);
  }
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

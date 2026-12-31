#!/usr/bin/env node
// Applies pending Prisma migrations as the first step of a production build.
//
// Vercel and Hostinger both build straight from a push to master, so no CI job
// sits between the merge and the deploy. Running `prisma migrate deploy` here
// means the schema is current before the new code goes live, on every host
// that builds it.
//
// When it runs:
//   MIGRATE_ON_BUILD=false  never (escape hatch for a broken migration).
//   MIGRATE_ON_BUILD=true   always (set it on Hostinger, and on a Vercel
//                           Preview scope whose database is its own branch).
//   unset, on Vercel        only when VERCEL_ENV=production.
//   unset, anywhere else    never, so local and CI builds stay offline.
//
// What it migrates: DATABASE_URL (or DIRECT_DATABASE_URL), then
// BACKUP_DATABASE_URL (or BACKUP_DIRECT_DATABASE_URL) when set. Each through
// a direct connection: DDL and Prisma's advisory lock need one, not the pooler.
//
// Any failure fails the build, so the old deployment keeps serving.
// Concurrent builds (Vercel and Hostinger at once) are safe: Prisma holds a
// Postgres advisory lock, the loser retries, then finds nothing pending.
//
// Pure helpers are exported for tests. Never logs a URL or credential.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const TRUE = new Set(["1", "true", "yes", "on"]);
const FALSE = new Set(["0", "false", "no", "off"]);
const RETRIES = 4;
const LOCK_WAIT_MS = 15_000;
const UNREACHABLE_WAIT_MS = 10_000;

/** Whether this build should migrate, and why. */
export function decide(env) {
  const flag = env.MIGRATE_ON_BUILD?.trim().toLowerCase();
  if (flag && FALSE.has(flag)) return { run: false, reason: "MIGRATE_ON_BUILD is off" };
  if (flag && TRUE.has(flag)) return { run: true, reason: "MIGRATE_ON_BUILD is on" };
  if (env.VERCEL === "1") {
    return env.VERCEL_ENV === "production"
      ? { run: true, reason: "Vercel production build" }
      : { run: false, reason: `Vercel ${env.VERCEL_ENV || "unknown"} build` };
  }
  return { run: false, reason: "not a production build (set MIGRATE_ON_BUILD=true to opt in)" };
}

/** Neon pooler host to direct host, without `channel_binding` (the schema engine rejects it). */
export function directUrl(source) {
  const url = new URL(source);
  const [first, ...rest] = url.hostname.split(".");
  url.hostname = [first.replace(/-pooler$/, ""), ...rest].join(".");
  url.searchParams.delete("channel_binding");
  return url.toString();
}

/**
 * Lets this connection write to a database that is fenced as the standby
 * (lib/standby/fence.ts), because a migration may change rows. Spaces must be
 * %20: the schema engine takes a plus sign literally.
 */
export function pastFence(source) {
  const url = new URL(source);
  if (!url.searchParams.has("options")) url.searchParams.set("options", "-c sahan.copy=on");
  return url.toString().replaceAll("+", "%20");
}

/** Which database the site uses now (lib/db/active.ts). "primary" when Redis cannot say. */
export async function activeName(env, fetcher = fetch) {
  const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = env;
  if (!env.BACKUP_DATABASE_URL || !url || !token) return "primary";
  try {
    const response = await fetcher(`${url}/get/sahan:db:standby`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5_000) });
    const { result } = await response.json();
    return JSON.parse(result ?? "{}").active === "backup" ? "backup" : "primary";
  } catch {
    return "primary";
  }
}

/** True for Neon's refusal of a project whose free hours or transfer ran out. */
export function isOverQuota(output) {
  return /exceeded the (?:data transfer |compute time )?quota/i.test(output);
}

/** Databases to migrate, primary first. */
export function targets(env) {
  const list = [];
  // A DIRECT_* URL only overrides how a configured database is reached; it
  // never adds a target on its own.
  if (env.DATABASE_URL) list.push({ name: "primary", url: env.DIRECT_DATABASE_URL || directUrl(env.DATABASE_URL) });
  if (env.BACKUP_DATABASE_URL) {
    list.push({ name: "backup", url: env.BACKUP_DIRECT_DATABASE_URL || directUrl(env.BACKUP_DATABASE_URL) });
  }
  return list;
}

/** True for Prisma's "could not get the advisory lock" failure. */
export function isLockTimeout(output) {
  return /advisory lock|P1002/i.test(output);
}

/**
 * True for Prisma's "can't reach database server" failure. A Neon compute that
 * is restarting refuses connections for a short time, and one such refusal
 * failed two production deploys in a row before this retry existed.
 */
export function isUnreachable(output) {
  return /\bP1001\b|can't reach database server/i.test(output);
}

function prismaBin() {
  try {
    return createRequire(import.meta.url).resolve("prisma/build/index.js");
  } catch {
    throw new Error("The prisma CLI is not installed. Install devDependencies in the build, or set MIGRATE_ON_BUILD=false.");
  }
}

function migrateOnce(bin, url) {
  return new Promise((resolve) => {
    // Both URL variables point at the target, so prisma.config.ts resolves it
    // whichever one it reads.
    const target = pastFence(url);
    const env = { ...process.env, DATABASE_URL: target, DIRECT_DATABASE_URL: target };
    const child = spawn(process.execPath, [bin, "migrate", "deploy"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const relay = (stream) => (chunk) => {
      output += chunk;
      stream.write(chunk);
    };
    child.stdout.on("data", relay(process.stdout));
    child.stderr.on("data", relay(process.stderr));
    child.on("close", (code) => resolve({ ok: code === 0, output }));
    child.on("error", (error) => resolve({ ok: false, output: String(error) }));
  });
}

async function migrate(bin, target) {
  for (let attempt = 1; ; attempt += 1) {
    console.log(`[migrate-on-build] ${target.name}: prisma migrate deploy (attempt ${attempt})`);
    const { ok, output } = await migrateOnce(bin, target.url);
    if (ok) return;
    const locked = isLockTimeout(output);
    if ((!locked && !isUnreachable(output)) || attempt >= RETRIES) {
      const error = new Error(`${target.name} database migration failed`);
      throw Object.assign(error, { unavailable: isUnreachable(output) || isOverQuota(output) });
    }
    console.log(
      locked
        ? `[migrate-on-build] ${target.name}: another build holds the migration lock, waiting`
        : `[migrate-on-build] ${target.name}: database unreachable, waiting`,
    );
    await new Promise((r) => setTimeout(r, locked ? LOCK_WAIT_MS : UNREACHABLE_WAIT_MS));
  }
}

async function main() {
  const decision = decide(process.env);
  if (!decision.run) {
    console.log(`[migrate-on-build] skipped: ${decision.reason}`);
    return;
  }
  const list = targets(process.env);
  if (list.length === 0) throw new Error("migrations requested but DATABASE_URL is not set");
  console.log(`[migrate-on-build] ${decision.reason}: ${list.map((t) => t.name).join(", ")}`);
  const bin = prismaBin();
  const active = await activeName(process.env);
  for (const target of list) {
    try {
      await migrate(bin, target);
    } catch (error) {
      // The database the site does not use may be out of hours. The switch back to it waits
      // until a later deploy has migrated it (lib/standby/copy.ts compares the migrations).
      if (target.name === active || !error.unavailable) throw error;
      console.warn(`[migrate-on-build] ${target.name}: not reachable, and the site does not use it now. Deploy again when it answers.`);
    }
  }
  console.log("[migrate-on-build] done");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[migrate-on-build] ${error.message}`);
    process.exit(1);
  });
}

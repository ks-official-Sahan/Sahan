import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_STEPS, STEP_RETRIES } from "@/lib/blog/topics/schedule";
import { DEFAULT_SITE_URLS } from "@/lib/site/active-url";

import { candidateOrigins, DAILY_MESSAGE_CAP, dailyMessages, decide, DEFAULT_ORIGINS, pickOrigin, SCHEDULES, stale, sync, WATCHDOG } from "../../scripts/qstash-schedules.mjs";

test("syncs only on Vercel production with a token, unless forced", () => {
  assert.equal(decide({ VERCEL: "1", VERCEL_ENV: "production" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t", VERCEL: "1", VERCEL_ENV: "production" }).run, true);
  assert.equal(decide({ QSTASH_TOKEN: "t", VERCEL: "1", VERCEL_ENV: "preview" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t", QSTASH_SYNC: "true" }).run, true);
  assert.equal(decide({ QSTASH_TOKEN: "t", QSTASH_SYNC: "false", VERCEL: "1", VERCEL_ENV: "production" }).run, false);
});

test("candidates: SITE_URLS, then the Vercel production host, then defaults; https only, no duplicates", () => {
  assert.deepEqual(DEFAULT_ORIGINS, [...DEFAULT_SITE_URLS]);
  const list = candidateOrigins({ SITE_URLS: "http://x.com, https://a.com", VERCEL_PROJECT_PRODUCTION_URL: "sahans.vercel.app" });
  assert.deepEqual(list.slice(0, 2), ["https://a.com", "https://sahans.vercel.app"]);
  assert.equal(new Set(list).size, list.length);
  assert.ok(!list.includes("http://x.com"));
});

test("picks the first host whose cron route answers 401 itself", async () => {
  const status: Record<string, number> = { "https://a.com": 308, "https://b.com": 401 };
  const fake = async (url: string | URL | Request) => {
    const s = status[new URL(String(url)).origin];
    if (!s) throw new Error("dns");
    return { status: s } as Response;
  };
  assert.deepEqual(await pickOrigin({ SITE_URLS: "https://dead.com https://a.com https://b.com" }, fake), { origin: "https://b.com" });
  assert.ok((await pickOrigin({}, async () => { throw new Error("offline"); })).error);
});

test("stale: drops hand-made and removed cron schedules for this site only", () => {
  const existing = [
    { scheduleId: "sahan-monitors", destination: "https://a.com/api/cron/monitors" },
    { scheduleId: "scd_manual", destination: "https://a.com/api/cron/monitors" },
    { scheduleId: "sahan-old-job", destination: "https://a.com/api/cron/old" },
    { scheduleId: "scd_other", destination: "https://other.com/api/cron/monitors" },
    { scheduleId: "scd_mine", destination: "https://a.com/api/other" },
  ];
  assert.deepEqual(stale(existing, "https://a.com").map((s: { scheduleId: string }) => s.scheduleId), ["scd_manual", "sahan-old-job"]);
  assert.ok(SCHEDULES.every((s: { id: string }) => s.id.startsWith("sahan-")));
});

test("skips without failing when there is no token", async () => {
  const lines: string[] = [];
  const ok = await sync({}, { log: (l: string) => lines.push(l), warn: (l: string) => lines.push(l) } as unknown as Console);
  assert.equal(ok, true);
  assert.match(lines[0], /skipped/);
});

test("the schedules stay under the daily message cap, retries included", () => {
  assert.equal(dailyMessages([{ cron: "*/5 * * * *", retries: 0 }]), 288);
  assert.equal(dailyMessages([{ cron: "0 2,14 * * *", retries: 2 }]), 6);
  assert.equal(dailyMessages([{ cron: "0 2 * * 1", retries: 2 }]), 3);
  assert.throws(() => dailyMessages([{ cron: "0 2 1 * *", retries: 0 }]));
  assert.throws(() => dailyMessages([{ cron: "0 2 * * 1-5", retries: 0 }]));
  // QStash's free plan holds ten schedules: these and the watchdog.
  assert.equal(SCHEDULES.length, 9);
  assert.equal(dailyMessages([WATCHDOG]), 48);
  assert.equal(dailyMessages(SCHEDULES), 70);
  // blog-topics adds 3 of those: one run and two retries.
  assert.equal(dailyMessages(SCHEDULES.filter((s) => s.id === "sahan-blog-topics")), 3);
  // A scheduled topic sends its own step messages on top (lib/blog/topics/schedule.ts).
  // The last one, MAX_STEPS + 1, only marks the topic failed.
  const stepMessages = (MAX_STEPS + 1) * (1 + STEP_RETRIES);
  assert.equal(stepMessages, 124);
  assert.ok(dailyMessages([...SCHEDULES, WATCHDOG]) + stepMessages <= DAILY_MESSAGE_CAP);
});

test("QStash starts the watchdog with its own token only, and keeps the schedule when the token is missing", async (t) => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body: init.body as string | undefined });
    if (url.endsWith("/api/cron/monitors") && !url.includes("qstash")) return new Response(null, { status: 401 });
    return url.endsWith("/v2/schedules") ? Response.json([{ scheduleId: WATCHDOG.id, destination: WATCHDOG.url }]) : Response.json({});
  });
  const quiet = { log: () => {}, warn: () => {} } as unknown as Console;
  const env = { VERCEL: "1", VERCEL_ENV: "production", QSTASH_TOKEN: "q", CRON_SECRET: "cron-secret", SITE_URLS: "https://a.com" };
  const toGitHub = () => calls.filter((c) => c.url.includes("api.github.com"));

  assert.equal(await sync(env, quiet), true);
  assert.equal(calls.filter((c) => c.method === "POST").length, SCHEDULES.length);
  assert.equal(toGitHub().length, 0);
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);

  assert.equal(await sync({ ...env, GITHUB_DISPATCH_TOKEN: "gh-token" }, quiet), true);
  const [start] = toGitHub();
  assert.equal(start.headers["Upstash-Forward-Authorization"], "Bearer gh-token");
  assert.equal(start.body, JSON.stringify({ ref: "master" }));
  assert.ok(calls.every((c) => c === start || !JSON.stringify(c).includes("gh-token")), "the GitHub token goes to GitHub's schedule only");
  assert.ok(!JSON.stringify(start).includes("cron-secret"));
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { CLAIM_MS } from "@/lib/blog/writing/sections";
import type { BlogTopicRow } from "@/lib/data/blog-topics";

import type { TopicStepResult } from "./core";
import { notifyReady } from "./notify";
import { qstashConfig, sendStep, startStepDirectly } from "./qstash";
import { BUSY_RETRY_SECONDS, MAX_STEPS, runDailySchedule, runScheduledStep, stepMessageSchema, STUCK_AFTER_MS, utcDay, type DailyDeps, type StartOutcome, type StepMessage } from "./schedule";

const NOW = new Date("2026-12-23T02:35:00Z");
const row = (over: Partial<BlogTopicRow> = {}) => ({ id: "t1", title: "T", state: "waiting", startedAt: null, ...over }) as BlogTopicRow;

function daily(over: Partial<DailyDeps> = {}, outcome: StartOutcome = "started") {
  const sent: StepMessage[] = [];
  const started: Array<[string, string]> = [];
  const failed: string[] = [];
  const deps: DailyDeps = {
    now: NOW,
    configured: true,
    enabled: async () => true,
    aiAvailable: async () => true,
    lastScheduled: async () => null,
    firstWaiting: async () => row(),
    start: async (id, day) => (started.push([id, day.toISOString()]), outcome),
    fail: async (id) => failed.push(id),
    send: async (message) => void sent.push(message),
    ...over,
  };
  return { deps, sent, started, failed };
}

test("the daily run starts the first waiting topic and sends its first step", async () => {
  const { deps, sent, started } = daily();
  assert.deepEqual(await runDailySchedule(deps), { ok: true, status: "started" });
  assert.deepEqual(started, [["t1", "2026-12-23T00:00:00.000Z"]]);
  assert.deepEqual(sent, [{ topicId: "t1", run: "2026-12-23", step: 1 }]);
});

test("nothing starts when off, empty, without QStash or without a provider", async () => {
  const cases: Array<[Partial<DailyDeps>, string]> = [
    [{ configured: false }, "not_configured"],
    [{ enabled: async () => false }, "off"],
    [{ firstWaiting: async () => null }, "empty"],
    [{ aiAvailable: async () => false }, "no_provider"],
  ];
  for (const [over, status] of cases) {
    const { deps, sent, started } = daily(over);
    assert.deepEqual(await runDailySchedule(deps), { ok: true, status });
    assert.deepEqual([sent, started], [[], []], status);
  }
});

test("a taken day sends nothing; a topic someone else took asks for another run", async () => {
  const day = daily({}, "day_taken");
  assert.deepEqual(await runDailySchedule(day.deps), { ok: true, status: "day_taken" });
  const topic = daily({}, "topic_taken");
  assert.deepEqual(await runDailySchedule(topic.deps), { ok: false, status: "topic_taken" });
  assert.deepEqual([day.sent, topic.sent], [[], []]);
});

test("a topic whose message was lost continues, also when off, and no second one starts", async () => {
  const lost = row({ id: "old", state: "writing", startedAt: new Date(NOW.getTime() - 86_400_000) });
  const { deps, sent, started } = daily({ lastScheduled: async () => lost, enabled: async () => false });
  assert.deepEqual(await runDailySchedule(deps), { ok: true, status: "continued" });
  assert.deepEqual(sent, [{ topicId: "old", run: "2026-12-23", step: 1 }]);
  assert.deepEqual(started, []);
});

test("a first message that could not be sent is sent by the job's next try", async () => {
  let topic: BlogTopicRow | null = null;
  const first = daily({ send: async () => { throw new Error("QStash is down"); } });
  await assert.rejects(runDailySchedule(first.deps));
  topic = row({ state: "writing", startedAt: NOW });
  const again = daily({ lastScheduled: async () => topic });
  assert.equal((await runDailySchedule(again.deps)).status, "continued");
  assert.deepEqual([again.sent.length, again.started.length], [1, 0]);
});

test("a stuck topic is failed and the queue moves on; a failed one is not retried", async () => {
  const stuck = row({ id: "old", state: "writing", startedAt: new Date(NOW.getTime() - STUCK_AFTER_MS - 1) });
  const one = daily({ lastScheduled: async () => stuck });
  assert.equal((await runDailySchedule(one.deps)).status, "started");
  assert.deepEqual([one.failed, one.sent[0]!.topicId], [["old"], "t1"]);

  const two = daily({ lastScheduled: async () => row({ id: "old", state: "failed" }), firstWaiting: async () => null });
  assert.equal((await runDailySchedule(two.deps)).status, "empty");
  assert.deepEqual(two.sent, []);
});

test("the day is the UTC day", () => {
  assert.equal(utcDay(new Date("2026-12-23T23:59:59+05:30")).toISOString(), "2026-12-23T00:00:00.000Z");
  assert.equal(utcDay(new Date("2026-12-24T01:00:00+05:30")).toISOString(), "2026-12-23T00:00:00.000Z");
});

const MESSAGE: StepMessage = { topicId: "t1", run: "2026-12-23", step: 4 };
async function step(result: TopicStepResult, message = MESSAGE) {
  const sent: StepMessage[] = [];
  const told: string[] = [];
  const failed: string[] = [];
  let ran = 0;
  const status = await runScheduledStep(message, {
    run: async () => (ran++, result),
    fail: async (id) => failed.push(id),
    send: async (next) => void sent.push(next),
    notifyReady: async (id, postId) => void told.push(`${id}:${postId}`),
  });
  return { status, sent, told, failed, ran };
}

test("only a saved step sends the next one, and only a draft sends the email", async () => {
  assert.deepEqual((await step({ status: "continue", done: 1, total: 3 })).sent, [{ ...MESSAGE, step: 5 }]);
  const ready = await step({ status: "ready", postId: "p1" });
  assert.deepEqual([ready.sent, ready.told], [[], ["t1:p1"]]);
  for (const result of [{ status: "failed", error: "no" }, { status: "busy" }, { status: "waiting" }, { status: "gone" }] as TopicStepResult[]) {
    const { status, sent, told } = await step(result);
    assert.deepEqual([status, sent, told], [result.status, [], []]);
  }
});

test("a chain that never ends is stopped", async () => {
  const { status, failed, ran } = await step({ status: "continue", done: 0, total: 0 }, { ...MESSAGE, step: MAX_STEPS + 1 });
  assert.deepEqual([status, failed, ran], ["failed", ["t1"], 0]);
});

test("a busy retry lands after the section's claim is over", () => {
  assert.ok(BUSY_RETRY_SECONDS * 1000 > CLAIM_MS);
});

test("step messages are checked", () => {
  assert.equal(stepMessageSchema.safeParse(MESSAGE).success, true);
  for (const bad of [null, {}, { ...MESSAGE, topicId: "a/b" }, { ...MESSAGE, step: 0 }, { ...MESSAGE, run: "today" }]) assert.equal(stepMessageSchema.safeParse(bad).success, false);
});

test("QStash needs its token and the cron secret", () => {
  assert.equal(qstashConfig({ QSTASH_TOKEN: "t" }), null);
  assert.equal(qstashConfig({ CRON_SECRET: "s" }), null);
  assert.deepEqual(qstashConfig({ QSTASH_TOKEN: " t ", CRON_SECRET: "s", QSTASH_URL: "https://q.example/" }), { token: "t", cronSecret: "s", url: "https://q.example" });
});

test("a step goes to the site's own route with the cron secret, and a repeat has the same id", async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const config = { token: "t", cronSecret: "s", url: "https://q.example" };
  const fake = (status: number) => (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  await sendStep(MESSAGE, "https://site.example", config, fake(200));
  await sendStep(MESSAGE, "https://site.example", config, fake(200));
  await sendStep({ ...MESSAGE, step: 5 }, "https://site.example", config, fake(200));
  assert.equal(calls[0]!.url, "https://q.example/v2/publish/https://site.example/api/cron/blog-topics/step");
  assert.equal(calls[0]!.headers["Upstash-Forward-Authorization"], "Bearer s");
  assert.deepEqual(JSON.parse(calls[0]!.body), MESSAGE);
  const ids = calls.map((call) => call.headers["Upstash-Deduplication-Id"]);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[1], ids[2]);
  await assert.rejects(sendStep(MESSAGE, "https://site.example", config, fake(500)), /500/);
});

test("without QStash the step starts on the site itself; silence means it is working, a refusal is an error", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  await startStepDirectly(MESSAGE, "https://site.example", "s", (async (url: string, init: RequestInit) => ((seen = { url, init }), new Response(null))) as unknown as typeof fetch);
  assert.equal(seen?.url, "https://site.example/api/cron/blog-topics/step");
  assert.equal((seen?.init.headers as Record<string, string>).Authorization, "Bearer s");
  const failing = (error: Error) => (async () => { throw error; }) as unknown as typeof fetch;
  await startStepDirectly(MESSAGE, "https://site.example", "s", failing(new DOMException("slow", "TimeoutError")));
  await assert.rejects(startStepDirectly(MESSAGE, "https://site.example", "s", failing(new Error("ECONNREFUSED"))), /ECONNREFUSED/);
  await assert.rejects(startStepDirectly(MESSAGE, "https://site.example", "s", (async () => new Response(null, { status: 508 })) as unknown as typeof fetch), /508/);
});

function mail(accept: boolean) {
  const claims = new Set<string>();
  const sent: string[][] = [];
  const can: Record<string, readonly string[]> = { MANAGER: ["publishBlog", "generateAI", "editBlog"], EDITOR: ["generateAI", "editBlog"], PUBLISHER: ["publishBlog"] };
  return {
    claims,
    sent,
    deps: {
      roles: async () => Object.keys(can),
      roleCan: async (role: string, permission: string) => can[role]!.includes(permission),
      emailsOf: async (role: string) => [`${role.toLowerCase()}@example.com`],
      claim: async (key: string) => !claims.has(key) && Boolean(claims.add(key)),
      release: async (key: string) => void claims.delete(key),
      send: async (to: string[]) => (sent.push(to), accept),
    },
  };
}

test("one email, only to people who can publish and manage the queue", async () => {
  const { deps, sent } = mail(true);
  await notifyReady("t1", deps);
  await notifyReady("t1", deps);
  assert.deepEqual(sent, [["manager@example.com"]]);
});

test("an email nobody got is tried again", async () => {
  const { deps, claims } = mail(false);
  await assert.rejects(notifyReady("t1", deps));
  assert.equal(claims.size, 0);
});

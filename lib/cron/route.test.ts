import assert from "node:assert/strict";
import { test } from "node:test";

// The route module loads the auth kit, which refuses to load without a secret. CI sets none.
process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";
process.env.CRON_SECRET = "test-secret-value-that-is-long-enough";

const request = () => new Request("https://example.test/api/cron/x", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });

async function world(options: { hold?: boolean; tookMs?: number } = {}) {
  const { cronRoute } = await import("./route");
  let clock = 0;
  const recorded: Array<[string, boolean]> = [];
  const drained: number[] = [];
  const deps = {
    now: () => clock,
    onHold: async () => options.hold ?? false,
    record: async (job: string, quiet: boolean) => void recorded.push([job, quiet]),
    drain: async (budgetMs: number) => void drained.push(budgetMs),
  };
  const work = async () => ((clock += options.tookMs ?? 1_000), Response.json({ ok: true }));
  return { cronRoute, deps, recorded, drained, work };
}

test("a job that used the database saves the queue after it, in the time that is left", async () => {
  const w = await world();
  assert.equal((await w.cronRoute("backup", w.work, w.deps)(request())).status, 200);
  assert.deepEqual([w.recorded, w.drained], [[["backup", false]], [20_000]]);

  const slow = await world({ tookMs: 45_000 });
  await slow.cronRoute("backup", slow.work, slow.deps)(request());
  assert.deepEqual(slow.drained, [5_000]);

  const full = await world({ tookMs: 50_000 });
  await full.cronRoute("backup", full.work, full.deps)(request());
  assert.deepEqual([full.recorded.length, full.drained], [1, []]);
});

test("a quiet monitors pass is recorded without the database and leaves the queue alone", async () => {
  const w = await world();
  await w.cronRoute("monitors", async (pass) => (pass.quiet(), w.work()), w.deps)(request());
  assert.deepEqual([w.recorded, w.drained], [[["monitors", true]], []]);
});

test("a full monitors pass saves the queue", async () => {
  const w = await world();
  await w.cronRoute("monitors", w.work, w.deps)(request());
  assert.deepEqual([w.recorded, w.drained], [[["monitors", false]], [20_000]]);
});

test("on hold only the monitors run, and nothing is saved from the queue", async () => {
  const w = await world({ hold: true });
  let ran = 0;
  const job = async () => (ran++, w.work());
  assert.deepEqual(await (await w.cronRoute("backup", job, w.deps)(request())).json(), { skipped: true, reason: "database on hold" });
  assert.equal(ran, 0);
  // Even a monitors run that did not call itself quiet cannot reach the queue.
  await w.cronRoute("monitors", job, w.deps)(request());
  assert.equal(ran, 1);
  assert.deepEqual(w.drained, []);
});

test("a failed job is not recorded and saves nothing", async () => {
  const w = await world();
  await w.cronRoute("backup", async () => new Response(null, { status: 500 }), w.deps)(request());
  assert.deepEqual([w.recorded, w.drained], [[], []]);
});

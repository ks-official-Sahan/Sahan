import assert from "node:assert/strict";
import { test } from "node:test";

import { openSecretSet, sealSecretSet } from "@sahan-sac/media-kit/seal";

import type { MediaAccountPatch, MediaAccountRow } from "@/lib/data/media-accounts";

import { figuresOf } from "./figures";
import { measureAccount, measureAccounts, type MeasureAuditEvent, type MeasureDeps } from "./measure";

const SECRET = "test-only-media-credentials-key-000001";
const START = Date.parse("2026-12-26T02:30:00Z");
const HOUR = 3_600_000;
const ACTOR = { id: "u1", email: "a@example.com", role: "SUPER_ADMIN" };
const CF_ACCOUNT = "0123456789abcdef0123456789abcdef";

const base = { readOnly: false, storageCapBytes: null, creditCap: null, testedAt: null, testPassed: true, testFailedStep: null, measuredAt: null, measuredBytes: null, measurement: null, measurementState: null, updatedById: null, createdAt: new Date(START), updatedAt: new Date(START), hints: {} };
const cloud = (id: string, extra: Partial<MediaAccountRow> = {}): MediaAccountRow => ({ ...base, id, provider: "cloudinary", name: id, settings: { cloudName: id }, sealed: sealSecretSet(SECRET, id, { apiKey: "key-value-1", apiSecret: "secret-value-1" }), ...extra });
const bucket = (id: string, extra: Partial<MediaAccountRow> = {}, more: Record<string, string> = {}): MediaAccountRow => ({
  ...base,
  id,
  provider: "r2",
  name: id,
  settings: { accountId: CF_ACCOUNT, bucket: `bucket-${id}`, publicUrl: `https://${id}.example.com` },
  sealed: sealSecretSet(SECRET, id, { accessKeyId: "key-value-1", secretAccessKey: "secret-value-1", ...more }),
  ...extra,
});

const listing = (sizes: number[], next?: string) =>
  new Response(`<ListBucketResult><IsTruncated>${Boolean(next)}</IsTruncated>${sizes.map((size, i) => `<Contents><Key>f${i}</Key><Size>${size}</Size><LastModified>2026-12-01T00:00:00Z</LastModified></Contents>`).join("")}${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ""}</ListBucketResult>`);
const refused = (code: string, status = 403) => new Response(`<Error><Code>${code}</Code></Error>`, { status });
const usage = (body: object) => Response.json({ plan: "Free", ...body });

type Answer = (url: URL) => Response | Promise<Response>;

/** Rows kept as the database keeps them; transactions run one after another, and a throw undoes them. */
function world(rows: MediaAccountRow[], answer: Answer) {
  const clock = { now: START };
  const calls: string[] = [];
  const audits: MeasureAuditEvent[] = [];
  const problems: unknown[] = [];
  const table = new Map(rows.map((row) => [row.id, structuredClone(row)]));
  const read = async (id: string) => structuredClone(table.get(id) ?? null);
  let queue: Promise<unknown> = Promise.resolve();
  const deps: MeasureDeps = {
    secret: SECRET,
    store: {
      list: async () => [...table.values()].map((row) => structuredClone(row)),
      get: read,
      transaction: (fn) => {
        const run = async () => {
          const before = structuredClone([...table]);
          const written: MeasureAuditEvent[] = [];
          try {
            const result = await fn({
              lock: async (id) => table.has(id),
              get: read,
              update: async (id: string, patch: MediaAccountPatch) => void table.set(id, { ...table.get(id)!, ...structuredClone(patch) }),
              audit: async (event) => void written.push(event),
            });
            audits.push(...written);
            return result;
          } catch (error) {
            table.clear();
            for (const [id, row] of before) table.set(id, row);
            throw error;
          }
        };
        const result = queue.then(run);
        queue = result.catch(() => undefined);
        return result;
      },
    },
    fetchFor: () => (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      calls.push(url.href);
      return answer(url);
    }) as typeof fetch,
    now: () => clock.now,
    onProblem: (info) => void problems.push(info),
  };
  const row = (id: string) => table.get(id)!;
  return { deps, clock, calls, audits, problems, row, figures: (id: string) => figuresOf(row(id)) };
}
const token = (url: URL) => url.searchParams.get("continuation-token");
const measure = (deps: MeasureDeps, id: string, budgetMs = 20_000) => measureAccount({ id, actor: ACTOR, budgetMs }, deps);

test("Cloudinary's plan figures are stored, and its reported credits become the first credit cap", async () => {
  const w = world([cloud("c")], () => usage({ storage: { usage: 5_000 }, credits: { usage: 3, limit: 25 } }));
  assert.deepEqual(await measure(w.deps, "c"), { id: "c", status: "measured" });
  assert.equal(w.row("c").measuredBytes, 5_000);
  assert.deepEqual(w.row("c").measuredAt, new Date(START));
  assert.deepEqual(w.figures("c").measurement?.cloudinary?.credits, { used: 3, limit: 25 });
  assert.equal(w.row("c").creditCap, 25);
  assert.deepEqual(w.audits.map((event) => event.action), ["media.account.measured", "media.account.limits"]);
});

test("a credit cap that a person cleared or set is left alone", async () => {
  const w = world([cloud("c"), cloud("set", { creditCap: 10 })], () => usage({ storage: { usage: 1 }, credits: { usage: 3, limit: 25 } }));
  await measure(w.deps, "c");
  w.row("c").creditCap = null;
  await measure(w.deps, "c");
  await measure(w.deps, "set");
  assert.deepEqual([w.row("c").creditCap, w.row("set").creditCap], [null, 10]);
});

test("a long bucket is listed in steps: partial first, then a later run goes on and finishes", async () => {
  const w = world([bucket("b")], (url) => {
    w.clock.now += 10_000;
    const at = token(url);
    return at === null ? listing([1, 2], "t1") : at === "t1" ? listing([10], "t2") : listing([100]);
  });
  assert.deepEqual(await measure(w.deps, "b"), { id: "b", status: "partial" });
  assert.equal(w.row("b").measuredBytes, null, "a partly done total is never shown as the total");
  assert.deepEqual(w.figures("b").state?.listing, { continuationToken: "t2", bytes: 13, objects: 3 });
  assert.deepEqual(await measure(w.deps, "b"), { id: "b", status: "measured" });
  assert.equal(w.row("b").measuredBytes, 113);
  assert.equal(w.figures("b").measurement?.objects, 4);
  assert.equal(w.figures("b").state?.listing, null);
  assert.equal(w.calls.length, 3, "no page is read twice");
});

test("a service that does not answer leaves the last figures and their time, with the reason", async () => {
  let up = true;
  const w = world([cloud("c"), bucket("b")], (url) => {
    if (!up) throw new Error("connect ECONNREFUSED secret-value-1");
    return url.hostname === "api.cloudinary.com" ? usage({ storage: { usage: 7 } }) : listing([9]);
  });
  await measure(w.deps, "c");
  await measure(w.deps, "b");
  up = false;
  w.clock.now += 24 * HOUR;
  for (const [id, bytes] of [["c", 7], ["b", 9]] as const) {
    assert.deepEqual(await measure(w.deps, id), { id, status: "failed", problem: "unavailable" });
    assert.equal(w.row(id).measuredBytes, bytes);
    assert.deepEqual(w.row(id).measuredAt, new Date(START));
    assert.equal(w.figures(id).state?.problem, "unavailable");
    assert.equal(w.figures(id).state?.triedAt, new Date(START + 24 * HOUR).toISOString());
  }
  assert.doesNotMatch(JSON.stringify([w.problems, w.audits, w.row("c").measurementState, w.row("b").measurementState]), /value-1/);
});

test("a failure in the middle of a listing keeps the pages already added up", async () => {
  let broken = true;
  const w = world([bucket("b")], (url) => (token(url) === null ? listing([5], "t1") : broken ? refused("SlowDown", 503) : listing([6])));
  assert.equal((await measure(w.deps, "b")).status, "failed");
  broken = false;
  assert.equal((await measure(w.deps, "b")).status, "measured");
  assert.equal(w.row("b").measuredBytes, 11);
  assert.equal(w.calls.filter((url) => !url.includes("continuation-token")).length, 1);
});

test("a continuation the service no longer accepts starts the listing again", async () => {
  const w = world([bucket("b")], (url) => (token(url) === "old" ? refused("InvalidArgument", 400) : listing([4])));
  const target = `|${CF_ACCOUNT}|||bucket-b`;
  w.row("b").measurementState = { target, triedAt: new Date(START - 48 * HOUR).toISOString(), listing: { continuationToken: "old", bytes: 999, objects: 9 }, problem: null, r2Problem: null };
  assert.equal((await measure(w.deps, "b")).status, "measured");
  assert.equal(w.row("b").measuredBytes, 4);
});

test("a key that may not list gives no figure, never zero", async () => {
  let allowed = true;
  const w = world([bucket("b")], () => (allowed ? listing([4]) : refused("AccessDenied")));
  await measure(w.deps, "b");
  allowed = false;
  assert.deepEqual(await measure(w.deps, "b"), { id: "b", status: "failed", problem: "not-permitted" });
  assert.equal(w.row("b").measuredBytes, null);
  assert.equal(w.row("b").measuredAt, null);
  assert.equal(w.figures("b").state?.problem, "not-permitted");
});

test("two runs at once: one writes, and the pages are counted once", async () => {
  const w = world([bucket("b")], (url) => {
    w.clock.now += 1;
    return token(url) === null ? listing([1], "t1") : token(url) === "t1" ? listing([10], "t2") : listing([100]);
  });
  const both = await Promise.all([measure(w.deps, "b", 1), measure(w.deps, "b", 1)]);
  assert.deepEqual(both.map((each) => each.status).sort(), ["partial", "superseded"]);
  assert.equal(w.audits.length, 1, "the run that wrote nothing leaves no audit row");
  await measure(w.deps, "b");
  assert.equal(w.row("b").measuredBytes, 111);
  assert.equal(w.figures("b").measurement?.objects, 3);
});

test("an account changed to another bucket during a run keeps nothing of the old one", async () => {
  const w = world([bucket("b")], () => {
    w.row("b").settings = { ...w.row("b").settings, bucket: "other" };
    return listing([50]);
  });
  assert.equal((await measure(w.deps, "b")).status, "superseded");
  assert.equal(w.row("b").measuredBytes, null);
});

test("a listing of one bucket is never continued in another", async () => {
  const w = world([bucket("b")], () => {
    w.clock.now += 60_000;
    return listing([50], "t1");
  });
  await measure(w.deps, "b");
  w.row("b").settings = { ...w.row("b").settings, bucket: "other" };
  await measure(w.deps, "b");
  assert.equal(w.figures("b").state?.listing?.bytes, 50);
});

test("account-wide R2 figures are asked for only with a saved analytics token, and fail on their own", async () => {
  let analytics = true;
  const group = { max: { payloadSize: 10, metadataSize: 1, objectCount: 2 }, dimensions: { bucketName: "b", datetime: "x" } };
  const w = world([bucket("b"), bucket("t", {}, { analyticsToken: "token-value-1" })], (url) => {
    if (url.hostname !== "api.cloudflare.com") return listing([4]);
    if (!analytics) return new Response("", { status: 500 });
    return Response.json({ data: { viewer: { accounts: [{ r2StorageAdaptiveGroups: [group], r2OperationsAdaptiveGroups: [{ sum: { requests: 7 }, dimensions: { actionType: "GetObject" } }] }] } } });
  });
  await measure(w.deps, "b");
  assert.ok(w.calls.every((url) => !url.includes("api.cloudflare.com")));
  await measure(w.deps, "t");
  const first = w.figures("t").measurement?.r2;
  assert.deepEqual(first, { at: new Date(START).toISOString(), storage: { bytes: 11, objects: 2 }, operations: { classA: 0, classB: 7, free: 0, unknown: 0 } });
  analytics = false;
  w.clock.now += HOUR;
  assert.equal((await measure(w.deps, "t")).status, "measured");
  assert.deepEqual(w.figures("t").measurement?.r2, first);
  assert.equal(w.figures("t").state?.r2Problem, "unavailable");
  w.row("t").sealed = sealSecretSet(SECRET, "t", { accessKeyId: "key-value-1", secretAccessKey: "secret-value-1" });
  await measure(w.deps, "t");
  assert.equal(w.figures("t").measurement?.r2, null, "a removed token takes its figures with it");
});

test("credentials that do not open are reported, and no service is asked", async () => {
  const w = world([cloud("c")], () => usage({}));
  assert.deepEqual(await measure({ ...w.deps, secret: "another-media-credentials-key-00000002" }, "c"), { id: "c", status: "failed", problem: "credentials" });
  assert.deepEqual(w.calls, []);
  assert.ok(openSecretSet([SECRET], "c", w.row("c").sealed));
});

test("nothing is stored when the audit row cannot be written", async () => {
  const w = world([cloud("c")], () => usage({ storage: { usage: 7 } }));
  const { store } = w.deps;
  w.deps.store = { ...store, transaction: (fn) => store.transaction((tx) => fn({ ...tx, audit: () => Promise.reject(new Error("audit")) })) };
  await assert.rejects(measure(w.deps, "c"));
  assert.equal(w.row("c").measuredBytes, null);
});

test("an unknown account is not found", async () => {
  assert.deepEqual(await measure(world([], () => usage({})).deps, "x"), { id: "x", status: "not-found" });
});

test("the daily run stops at its time limit, and the next one starts with the accounts left out", async () => {
  const w = world(["a", "b", "c"].map((id) => cloud(id)), () => {
    w.clock.now += 20_000;
    return usage({ storage: { usage: 1 } });
  });
  assert.deepEqual(await measureAccounts({ deadline: START + 35_000 }, w.deps), { measured: 2, partial: 0, failed: 0, waiting: 1 });
  w.calls.length = 0;
  w.clock.now += 24 * HOUR;
  await measureAccounts({ deadline: w.clock.now + 10_000 }, w.deps);
  assert.match(w.calls[0]!, /\/c\/usage/);
});

test("a huge bucket does not use up the time of the other accounts", async () => {
  const w = world([bucket("huge"), cloud("c")], (url) => {
    w.clock.now += 1_000;
    return url.hostname === "api.cloudinary.com" ? usage({ storage: { usage: 1 } }) : listing([1], `t${w.clock.now}`);
  });
  assert.deepEqual(await measureAccounts({ deadline: START + 30_000 }, w.deps), { measured: 1, partial: 1, failed: 0, waiting: 0 });
  assert.ok(w.clock.now <= START + 30_000);
});

test("a repeated daily run asks no service again, but goes on with a listing; it writes no audit row for the figures", async () => {
  let pages = 0;
  const w = world([cloud("c", { creditCap: 5 }), bucket("b")], (url) => {
    if (url.hostname === "api.cloudinary.com") return usage({ storage: { usage: 1 } });
    w.clock.now += 40_000;
    return ++pages < 2 ? listing([1], "t1") : listing([2]);
  });
  await measureAccounts({ deadline: START + 35_000 }, w.deps);
  w.calls.length = 0;
  await measureAccounts({ deadline: w.clock.now + 35_000 }, w.deps);
  assert.equal(w.calls.length, 1);
  assert.equal(w.row("b").measuredBytes, 3);
  assert.deepEqual(w.audits, []);
});

test("an account that breaks the run does not stop the others", async () => {
  const w = world([cloud("a"), cloud("b")], () => usage({ storage: { usage: 1 } }));
  const { store } = w.deps;
  let first = true;
  w.deps.store = { ...store, transaction: (fn) => (first ? ((first = false), Promise.reject(new Error("write failed"))) : store.transaction(fn)) };
  assert.deepEqual(await measureAccounts({ deadline: START + 35_000 }, w.deps), { measured: 1, partial: 0, failed: 1, waiting: 0 });
});

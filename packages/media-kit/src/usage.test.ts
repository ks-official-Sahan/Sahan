import assert from "node:assert/strict";
import { test } from "node:test";

import type { BucketAccount } from "./accounts";
import { StorageError, type FailureKind } from "./storage";
import * as usage from "./usage";

const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

/** Asserts a StorageError of `kind` whose whole printed form, cause included, shows none of `secrets`. */
async function failsAs(run: Promise<unknown>, kind: FailureKind, secrets: string[]) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof StorageError);
    assert.equal(error.kind, kind);
    const shown = `${error.message} ${error.stack} ${JSON.stringify(error)} ${String((error.cause as Error | undefined)?.message)}`;
    for (const secret of secrets) assert.ok(!shown.includes(secret), "a credential reached the error");
    return true;
  });
}

// --- Cloudinary ---

const cloud = { id: "cld", cloudName: "my-cloud", apiKey: "cld-key", apiSecret: "cld-secret" };
const basic = Buffer.from("cld-key:cld-secret").toString("base64");
const NOTHING = { used: null, limit: null };

test("Cloudinary usage: every figure with its limit, from one signed request", async () => {
  let seen: { url: string; auth: string | null } | null = null;
  const figures = await usage.fetchCloudinaryUsage(cloud, async (url, init) => {
    seen = { url: String(url), auth: new Headers(init?.headers).get("authorization") };
    return Response.json({
      plan: "Free",
      last_updated: "2026-12-25",
      storage: { usage: 500, limit: 1000, used_percent: 50 },
      bandwidth: { usage: 0, limit: 2000 },
      transformations: { usage: 7, limit: 100 },
      objects: { usage: 42 },
      credits: { usage: 1.5, limit: 25, used_percent: 6 },
    });
  });
  assert.deepEqual(seen, { url: "https://api.cloudinary.com/v1_1/my-cloud/usage", auth: `Basic ${basic}` });
  assert.deepEqual(figures, {
    plan: "Free",
    lastUpdated: "2026-12-25",
    storage: { used: 500, limit: 1000 },
    bandwidth: { used: 0, limit: 2000 },
    transformations: { used: 7, limit: 100 },
    objects: { used: 42, limit: null },
    credits: { used: 1.5, limit: 25 },
  });
});

test("Cloudinary usage: what is missing or malformed is null, never zero", async () => {
  const figures = await usage.fetchCloudinaryUsage(cloud, json({ storage: { usage: "12", limit: 0 }, bandwidth: null, objects: 3 }));
  assert.deepEqual(figures, { plan: null, lastUpdated: null, storage: NOTHING, bandwidth: NOTHING, transformations: NOTHING, objects: NOTHING, credits: NOTHING });
});

test("Cloudinary usage: failures have a kind and never show a credential", async () => {
  const secrets = ["cld-key", "cld-secret", basic];
  const echo = `bad ${secrets.join(" ")}`;
  await failsAs(usage.fetchCloudinaryUsage(cloud, json({ error: { message: echo } }, 401)), "auth", secrets);
  await failsAs(usage.fetchCloudinaryUsage(cloud, json({ error: { message: echo } }, 420)), "rate-limited", secrets);
  await failsAs(usage.fetchCloudinaryUsage(cloud, async () => { throw new TypeError(echo); }), "unavailable", secrets);
  await failsAs(usage.fetchCloudinaryUsage(cloud, async () => new Response(echo)), "unavailable", secrets);
  await failsAs(usage.fetchCloudinaryUsage(cloud, json(null)), "unavailable", secrets);
});

// --- Bucket measuring ---

const bucket: BucketAccount = {
  id: "r2-main", provider: "r2", slot: 1, capBytes: null, readOnly: false,
  endpoint: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", region: "auto", bucket: "media",
  accessKeyId: "r2-key-id", secretAccessKey: "r2-secret", publicUrl: "https://media.example.com",
};
const page = (sizes: number[], next?: string) =>
  `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${Boolean(next)}</IsTruncated>${sizes
    .map((size, index) => `<Contents><Key>f${index}</Key><Size>${size}</Size></Contents>`)
    .join("")}${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ""}</ListBucketResult>`;

/** Serves pages by continuation token ("" is the first) and records what was asked. */
function listing(pages: Record<string, string>) {
  const asked: string[] = [];
  const fetchFn = async (url: unknown) => {
    const token = new URL(String(url)).searchParams.get("continuation-token") ?? "";
    asked.push(token);
    return new Response(pages[token]);
  };
  return { asked, fetchFn };
}

test("a large bucket is measured in bounded steps that resume from stored state", async () => {
  const { asked, fetchFn } = listing({ "": page([10, 20], "b"), b: page([30], "c"), c: page([40]) });
  const first = await usage.measureBucketStep(bucket, { maxPages: 2 }, fetchFn);
  assert.deepEqual(first, { status: "partial", state: { continuationToken: "c", bytes: 60, objects: 3 } });
  assert.deepEqual(asked, ["", "b"]);
  assert.ok(first.status === "partial");
  const stored = JSON.parse(JSON.stringify(first.state)) as usage.BucketMeasureState;
  assert.deepEqual(await usage.measureBucketStep(bucket, { maxPages: 2, state: stored }, fetchFn), { status: "done", bytes: 100, objects: 4 });
  assert.deepEqual(asked, ["", "b", "c"]);
});

test("an empty bucket measures zero", async () => {
  assert.deepEqual(await usage.measureBucketStep(bucket, { maxPages: 1 }, listing({ "": page([]) }).fetchFn), { status: "done", bytes: 0, objects: 0 });
});

test("a key that may not list is not permitted; a wrong key is an auth failure", async () => {
  const denied = (code: string) => async () => new Response(`<Error><Code>${code}</Code><Message>r2-key-id</Message></Error>`, { status: 403 });
  assert.deepEqual(await usage.measureBucketStep(bucket, { maxPages: 1 }, denied("AccessDenied")), { status: "not-permitted" });
  await failsAs(usage.measureBucketStep(bucket, { maxPages: 1 }, denied("SignatureDoesNotMatch")), "auth", ["r2-key-id", "r2-secret"]);
});

test("a listing that cannot be added up fails instead of giving a low total", async () => {
  const cutShort = page([10], "b").replace(/<NextContinuationToken>.*<\/NextContinuationToken>/, "");
  for (const body of ["<html>login</html>", cutShort, page([Number.NaN])]) {
    await failsAs(usage.measureBucketStep(bucket, { maxPages: 1 }, async () => new Response(body)), "unavailable", []);
  }
  await failsAs(usage.measureBucketStep(bucket, { maxPages: 5 }, listing({ "": page([1], "b"), b: page([1], "b") }).fetchFn), "unavailable", []);
  await failsAs(usage.measureBucketStep(bucket, { maxPages: 1 }, async () => { throw new TypeError("bad header r2-key-id"); }), "unavailable", ["r2-key-id"]);
  await failsAs(usage.measureBucketStep(bucket, { maxPages: 0 }, listing({}).fetchFn), "rejected", []);
});

// --- R2 analytics ---

const analytics = { id: "r2-main", cloudflareAccountId: "0123456789abcdef0123456789abcdef", token: "cf-token" };
const graph = (account: unknown, errors: unknown = null) => json({ data: { viewer: { accounts: account ? [account] : [] } }, errors });
const stored = (bucketName: string, datetime: string, payloadSize: number, metadataSize: number, objectCount: number) => ({
  max: { payloadSize, metadataSize, objectCount },
  dimensions: { bucketName, datetime },
});
const operation = (actionType: string, requests: number) => ({ sum: { requests }, dimensions: { actionType } });

test("R2 analytics: latest storage per bucket summed, operations split by class", async () => {
  let sent: { url: string; auth: string | null; body: { query: string; variables: Record<string, string> } } | null = null;
  const answer = graph({
    r2StorageAdaptiveGroups: [
      stored("a", "2026-12-26T09:00:00Z", 100, 5, 2),
      stored("eu_a", "2026-12-26T08:00:00Z", 30, 0, 1),
      stored("a", "2026-12-25T09:00:00Z", 900, 5, 9),
    ],
    r2OperationsAdaptiveGroups: [operation("PutObject", 10), operation("ListObjects", 5), operation("GetObject", 70), operation("DeleteObject", 3), operation("BrandNewCall", 2)],
  });
  const figures = await usage.fetchR2AccountUsage(analytics, async (url, init) => {
    sent = { url: String(url), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) };
    return answer();
  }, new Date("2026-12-26T10:00:00Z"));
  assert.deepEqual(figures, { storage: { bytes: 135, objects: 3 }, operations: { classA: 15, classB: 70, free: 3, unknown: 2 } });
  const { url, auth, body } = sent!;
  assert.equal(url, "https://api.cloudflare.com/client/v4/graphql");
  assert.equal(auth, "Bearer cf-token");
  assert.doesNotMatch(body.query, /bucketName:/);
  assert.deepEqual(body.variables, {
    accountTag: analytics.cloudflareAccountId,
    monthStart: "2026-12-01T00:00:00.000Z",
    storageSince: "2026-12-24T10:00:00.000Z",
    now: "2026-12-26T10:00:00.000Z",
  });
});

test("R2 analytics: storage it did not report is null; a month without operations is zero", async () => {
  const none = { classA: 0, classB: 0, free: 0, unknown: 0 };
  assert.deepEqual(await usage.fetchR2AccountUsage(analytics, graph({ r2StorageAdaptiveGroups: [], r2OperationsAdaptiveGroups: [] })), { storage: null, operations: none });
  const noSize = { max: { objectCount: 1 }, dimensions: { bucketName: "a" } };
  const partial = await usage.fetchR2AccountUsage(analytics, graph({ r2StorageAdaptiveGroups: [stored("b", "2026-12-26T09:00:00Z", 1, 0, 1), noSize] }));
  assert.deepEqual(partial, { storage: null, operations: null });
});

test("R2 analytics: errors count even with HTTP 200, and never show the token", async () => {
  const usable = { r2StorageAdaptiveGroups: [], r2OperationsAdaptiveGroups: [] };
  const run = (fetchFn: typeof fetch) => usage.fetchR2AccountUsage(analytics, fetchFn);
  const said = (message: string) => graph(usable, [{ message: `${message} cf-token` }]);
  await failsAs(run(said("not authorized for that account")), "auth", ["cf-token"]);
  await failsAs(run(said("rate limiter budget depleted, try again after 5 minutes")), "rate-limited", ["cf-token"]);
  await failsAs(run(said("unable to execute query, please try again later")), "unavailable", ["cf-token"]);
  await failsAs(run(said("unknown field")), "rejected", ["cf-token"]);
  await failsAs(run(json({ errors: [{ message: "cf-token" }] }, 403)), "auth", ["cf-token"]);
  await failsAs(run(async () => { throw new TypeError('"Bearer cf-token" is an invalid header value'); }), "unavailable", ["cf-token"]);
  // A token that cannot see the account gets an empty list, not an error.
  await failsAs(run(graph(null)), "auth", ["cf-token"]);
});

// --- Caps ---

const caps = { recordedBytes: 0, measuredBytes: null, capBytes: 1000, creditsUsed: null, creditCap: null };

test("a storage cap warns from 80% and is full from 95%, the new file counted", () => {
  const state = (recordedBytes: number, newFileBytes?: number) => usage.evaluateCaps({ ...caps, recordedBytes, newFileBytes }).state;
  assert.equal(state(799), "ok");
  assert.equal(state(800), "warning");
  assert.equal(state(949), "warning");
  assert.equal(state(950), "full");
  assert.equal(state(900, 49), "warning");
  assert.equal(state(900, 50), "full");
  assert.equal(state(100, 850), "full");
  assert.equal(state(100, 800), "ok");
});

test("the larger of recorded and measured storage decides", () => {
  assert.deepEqual(usage.evaluateCaps({ ...caps, recordedBytes: 100, measuredBytes: 960 }), { state: "full", reason: "storage", usedBytes: 960, creditsUnknown: false });
  assert.deepEqual(usage.evaluateCaps({ ...caps, recordedBytes: 810, measuredBytes: 10 }), { state: "warning", reason: "storage", usedBytes: 810, creditsUnknown: false });
});

test("a credit cap decides on its own, and says when the credits are unknown", () => {
  const credits = (creditsUsed: number | null, recordedBytes = 0) => usage.evaluateCaps({ ...caps, recordedBytes, creditsUsed, creditCap: 20 });
  assert.deepEqual(credits(15), { state: "ok", reason: null, usedBytes: 0, creditsUnknown: false });
  assert.deepEqual(credits(16), { state: "warning", reason: "credits", usedBytes: 0, creditsUnknown: false });
  assert.deepEqual(credits(19, 850), { state: "full", reason: "credits", usedBytes: 850, creditsUnknown: false });
  assert.deepEqual(credits(null), { state: "ok", reason: null, usedBytes: 0, creditsUnknown: true });
});

test("no cap never fills; a cap of zero always is full", () => {
  assert.equal(usage.evaluateCaps({ ...caps, recordedBytes: 1e15, capBytes: null }).state, "ok");
  assert.equal(usage.evaluateCaps({ ...caps, capBytes: 0 }).state, "full");
});

test("default caps: R2 10 GB, Cloudinary its reported credits, others none", () => {
  assert.deepEqual(usage.defaultCaps("r2"), { capBytes: 10_000_000_000, creditCap: null });
  assert.deepEqual(usage.defaultCaps("cloudinary", 25), { capBytes: null, creditCap: 25 });
  assert.deepEqual(usage.defaultCaps("cloudinary", null), { capBytes: null, creditCap: null });
  assert.deepEqual(usage.defaultCaps("s3", 25), { capBytes: null, creditCap: null });
});

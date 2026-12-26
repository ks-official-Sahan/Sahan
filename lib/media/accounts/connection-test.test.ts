import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

import type { StorageAccount } from "@sahan-sac/media-kit/accounts";

import { pinnedFetch } from "@/lib/monitoring/pinned-fetch";

import { testConnection } from "./connection-test";

const BUCKET: StorageAccount = {
  id: "r2-main", provider: "r2", slot: 0, capBytes: null, readOnly: false, region: "auto", bucket: "media",
  endpoint: "https://account.r2.example", publicUrl: "https://cdn.example.com", accessKeyId: "fake-id", secretAccessKey: "fake-secret",
};
const CLOUD: StorageAccount = { id: "cloud", provider: "cloudinary", slot: 0, capBytes: null, readOnly: false, cloudName: "demo", apiKey: "k", apiSecret: "s" };
const SITE = "https://site.example";

type Step = "PUT" | "GET" | "OPTIONS" | "DELETE" | "POST";

/** A bucket (or Cloudinary) that stores the file; `answers` replaces the answer to one method. */
function service(answers: Partial<Record<Step, () => Response>> = {}) {
  const calls: Array<{ method: string; url: string; headers: Headers }> = [];
  let stored: BodyInit | null = null;
  const fetchFn = (async (input: string, init: RequestInit = {}) => {
    const method = (init.method ?? "GET") as Step;
    calls.push({ method, url: input, headers: new Headers(init.headers) });
    if (answers[method]) return answers[method]();
    if (method === "PUT") return (stored = init.body as BodyInit), new Response(null, { status: 200 });
    if (method === "POST") {
      const form = new URLSearchParams(init.body as string);
      stored = Buffer.from(form.get("file")!.split(",")[1], "base64");
      const public_id = `${form.get("folder")}/${form.get("public_id")}`;
      return Response.json({ public_id, format: "png", bytes: 1, folder: form.get("folder"), secure_url: `https://res.cloudinary.com/demo/image/upload/${public_id}.png` });
    }
    if (method === "GET") return new Response(stored);
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": SITE, "access-control-allow-methods": "GET, PUT", "access-control-allow-headers": "Content-Type" } });
    if (input.includes("cloudinary")) return Response.json({ deleted: { [new URL(input).searchParams.get("public_ids[]")!]: "deleted" } });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return { calls, methods: () => calls.map((call) => call.method), fetchFn };
}
const run = (account: StorageAccount, answers?: Parameters<typeof service>[0]) => {
  const s = service(answers);
  return testConnection(account, { fetchFn: s.fetchFn, siteOrigin: SITE }).then((result) => ({ result, ...s }));
};

test("a bucket that works: written, read at its public address, open to the site's uploads, and deleted", async () => {
  const { result, calls, methods } = await run(BUCKET);
  assert.deepEqual(result, { passed: true });
  assert.deepEqual(methods(), ["PUT", "GET", "OPTIONS", "DELETE"]);
  const [put, get, options, del] = calls;
  assert.match(put.url, /^https:\/\/account\.r2\.example\/media\/sahan\/.+[a-f0-9]{24}\.png$/);
  assert.equal(get.url, put.url.replace("https://account.r2.example/media", "https://cdn.example.com"));
  assert.equal(del.url, put.url);
  assert.equal(options.url, put.url);
  assert.equal(options.headers.get("origin"), SITE);
  assert.equal(options.headers.get("access-control-request-method"), "PUT");
  assert.equal(options.headers.get("access-control-request-headers"), "content-type");
});

test("each test uses a new key", async () => {
  const keys = await Promise.all([run(BUCKET), run(BUCKET)]);
  assert.notEqual(keys[0].calls[0].url, keys[1].calls[0].url);
});

test("Cloudinary is written, read and deleted; it needs no upload rule for the site", async () => {
  const { result, calls, methods } = await run(CLOUD);
  assert.deepEqual(result, { passed: true });
  assert.deepEqual(methods(), ["POST", "GET", "DELETE"]);
  assert.match(calls[2].url, /public_ids%5B%5D=sahan%2F/);
});

const refused = () => new Response("<Code>AccessDenied</Code>", { status: 403 });
const unreachable = () => {
  throw new Error("CANARY no answer");
};

test("the step that failed is named, and the delete is tried whatever failed", async () => {
  const cases: Array<[StorageAccount, Parameters<typeof service>[0], string, string[]]> = [
    [BUCKET, { PUT: refused }, "write", ["PUT", "DELETE"]],
    [BUCKET, { PUT: unreachable, DELETE: refused }, "write", ["PUT", "DELETE"]],
    [BUCKET, { GET: refused }, "read", ["PUT", "GET", "DELETE"]],
    [BUCKET, { GET: () => new Response("<html>a page for every address</html>") }, "read", ["PUT", "GET", "DELETE"]],
    [BUCKET, { GET: refused, DELETE: refused }, "read", ["PUT", "GET", "DELETE"]],
    [BUCKET, { OPTIONS: refused }, "browser", ["PUT", "GET", "OPTIONS", "DELETE"]],
    [BUCKET, { DELETE: refused }, "delete", ["PUT", "GET", "OPTIONS", "DELETE"]],
    [CLOUD, { POST: refused }, "write", ["POST", "DELETE"]],
    [CLOUD, { DELETE: () => Response.json({ deleted: {} }) }, "delete", ["POST", "GET", "DELETE"]],
  ];
  for (const [account, answers, step, methods] of cases) {
    const got = await run(account, answers);
    assert.deepEqual(got.result, { passed: false, step });
    assert.deepEqual(got.methods(), methods);
  }
});

test("a bucket that allows another site, another method or no content type fails the browser step", async () => {
  const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT", "access-control-allow-headers": "*" };
  const browser = async (change: Record<string, string>) => (await run(BUCKET, { OPTIONS: () => new Response(null, { status: 200, headers: { ...headers, ...change } }) })).result.passed;
  assert.equal(await browser({}), true);
  assert.equal(await browser({ "access-control-allow-origin": "https://other.example" }), false);
  assert.equal(await browser({ "access-control-allow-methods": "GET, HEAD" }), false);
  assert.equal(await browser({ "access-control-allow-headers": "x-other" }), false);
});

test("the pinned fetch sends the preflight as written", async () => {
  const seen: Array<Record<string, unknown>> = [];
  const server = createServer((request, response) => {
    seen.push({ method: request.method, origin: request.headers.origin, wants: request.headers["access-control-request-method"] });
    response.writeHead(204).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await pinnedFetch(["127.0.0.1"], `http://bucket.example:${(server.address() as AddressInfo).port}/x`, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "PUT" } });
  } finally {
    server.close();
  }
  assert.deepEqual(seen, [{ method: "OPTIONS", origin: SITE, wants: "PUT" }]);
});

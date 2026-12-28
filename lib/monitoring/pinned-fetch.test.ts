import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { gzipSync } from "node:zlib";

import { connectAttemptMs, pinnedFetch } from "./pinned-fetch";

test("every address gets a connect attempt inside the shortest caller deadline", () => {
  assert.equal(connectAttemptMs(1), 3_000);
  // Still far over Node's 250 ms, which a slow first address needs.
  assert.equal(connectAttemptMs(2), 2_000);
  for (const count of [1, 2, 3, 4, 8, 16]) {
    assert.ok(connectAttemptMs(count) * (count - 1) < 5_000, `${count} addresses`);
    assert.ok(connectAttemptMs(count) >= 10);
  }
});

// The names used here end in ".invalid" and never resolve: only the pinned address can answer.
describe("pinnedFetch", () => {
  let server: Server;
  let origin = "";
  const local = ["127.0.0.1"];

  before(async () => {
    server = createServer(async (req, res) => {
      if (req.url === "/gzip") {
        res.setHeader("Content-Encoding", "gzip");
        return res.end(gzipSync("needle in here"));
      }
      if (req.url === "/redirect") return res.writeHead(302, { location: "/echo" }).end();
      if (req.url === "/stream") return void res.write("first");
      if (req.url === "/hang") return;
      let body = "";
      for await (const chunk of req) body += chunk;
      res.end(JSON.stringify({ host: req.headers.host, method: req.method, type: req.headers["content-type"], key: req.headers["x-key"], length: req.headers["content-length"], body }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://rebind.invalid:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
  });

  test("connects to the approved address and keeps the host name", async () => {
    const response = await pinnedFetch(local, `${origin}/echo`);
    assert.equal(response.status, 200);
    assert.equal(((await response.json()) as { host: string }).host, new URL(origin).host);
  });

  test("sends the method, headers and body, from init or from a Request", async () => {
    const init = { method: "POST", headers: { "Content-Type": "application/json", "X-Key": "k" }, body: '{"é":1}' };
    for (const response of [await pinnedFetch(local, new URL(`${origin}/echo`), init), await pinnedFetch(local, new Request(`${origin}/echo`, init))]) {
      const { host: _host, ...seen } = (await response.json()) as Record<string, string>;
      assert.deepEqual(seen, { method: "POST", type: "application/json", key: "k", length: "8", body: '{"é":1}' });
    }
  });

  test("decodes a compressed body and returns a redirect instead of following it", async () => {
    assert.equal(await (await pinnedFetch(local, `${origin}/gzip`)).text(), "needle in here");
    assert.equal((await pinnedFetch(local, `${origin}/redirect`)).status, 302);
  });

  test("a server that never answers fails with the signal's own error", async () => {
    await assert.rejects(pinnedFetch(local, `${origin}/hang`, { signal: AbortSignal.timeout(50) }), { name: "TimeoutError" });
    await assert.rejects(pinnedFetch(local, `${origin}/echo`, { signal: AbortSignal.abort() }), { name: "AbortError" });
  });

  test("sends a stream of a stated length as it is, and a stream that breaks fails the request", async () => {
    const send = (body: ReadableStream<Uint8Array>, length: number) =>
      pinnedFetch(local, `${origin}/echo`, { method: "PUT", headers: { "content-length": String(length) }, body, duplex: "half" } as RequestInit);
    const seen = (await (await send(new Blob(["one ", "two"]).stream(), 7)).json()) as Record<string, string>;
    assert.equal(seen.body, "one two");
    assert.equal(seen.length, "7");
    let sent = false;
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) return controller.error(new Error("source broke"));
        sent = true;
        controller.enqueue(new Uint8Array(3));
      },
    });
    await assert.rejects(send(broken, 7), /source broke/);
  });

  test("streams the body, and an abort during it reaches the reader", async () => {
    const controller = new AbortController();
    const reader = (await pinnedFetch(local, `${origin}/stream`, { signal: controller.signal })).body!.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), "first");
    controller.abort();
    await assert.rejects(reader.read(), { name: "AbortError" });
  });
});

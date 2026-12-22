import { test } from "node:test";
import { strict as assert } from "node:assert";

import { embeddable, linkHealthJob, verdict, type LinkHealthMap } from "./link-health";

const result = (ok: boolean, message: string) => ({ ok, latencyMs: 1, message });

test("verdict: only certain failures count as down; bot walls and timeouts are unknown or up", () => {
  assert.equal(verdict(result(true, "HTTP 200 in 5 ms")), true);
  assert.equal(verdict(result(false, "HTTP 404")), false);
  assert.equal(verdict(result(false, "HTTP 410")), false);
  assert.equal(verdict(result(false, "HTTP 503")), false);
  assert.equal(verdict(result(false, "HTTP 403")), true);
  assert.equal(verdict(result(false, "HTTP 429")), true);
  assert.equal(verdict(result(false, "HTTP 999")), true);
  assert.equal(verdict(result(false, "ENOTFOUND")), false);
  assert.equal(verdict(result(false, "ECONNREFUSED")), false);
  assert.equal(verdict(result(false, "CERT_HAS_EXPIRED")), false);
  assert.equal(verdict(result(false, "The operation was aborted due to timeout")), undefined);
  assert.equal(verdict(result(false, "ECONNRESET")), undefined);
  assert.equal(verdict(result(false, "too many redirects")), undefined);
});

// `saved` lists Works edited after the read: their conditional write matches nothing.
function fakeRepo(rows: Array<{ id: string; links: unknown; linkHealth: LinkHealthMap }>, saved: string[] = []) {
  const writes: Array<{ id: string; health: LinkHealthMap; updatedAt: Date }> = [];
  const updatedAt = new Date("2026-01-01T00:00:00Z");
  return {
    writes,
    updatedAt,
    repo: {
      listLinks: async () => rows.map((row) => ({ ...row, updatedAt })),
      setLinkHealth: async (id: string, health: LinkHealthMap, at: Date) => {
        if (saved.includes(id)) return false;
        writes.push({ id, health, updatedAt: at });
        return true;
      },
    },
  };
}

test("job: a Work saved after the read is not written and is counted as skipped", async () => {
  const { repo, writes } = fakeRepo(
    [
      { id: "a", links: [{ url: "https://dead.test" }], linkHealth: {} },
      { id: "b", links: [{ url: "https://dead.test" }], linkHealth: {} },
    ],
    ["a"]
  );
  const check = async () => result(false, "ENOTFOUND");
  const out = await linkHealthJob({ repo, check, now, wait });

  assert.deepEqual(out, { checked: 1, down: 1, changed: 1, skipped: 1 });
  assert.deepEqual(writes.map((write) => write.id), ["b"], "the stale Work is left alone; b is written");
});

const now = () => new Date("2026-12-15T02:25:00Z");
const wait = async () => {};

test("job: marks a dead link down after a recheck, keeps updatedAt, checks shared URLs once", async () => {
  const calls: string[] = [];
  const { repo, writes, updatedAt } = fakeRepo([
    { id: "a", links: [{ kind: "website", url: "https://dead.test" }, { kind: "mirror", url: "https://ok.test" }], linkHealth: {} },
    { id: "b", links: [{ kind: "website", url: "https://ok.test" }], linkHealth: { "https://ok.test": { up: true, checkedAt: "x" } } },
  ]);
  const check = async (url: string) => {
    calls.push(url);
    return url === "https://dead.test" ? result(false, "ENOTFOUND") : result(true, "HTTP 200");
  };
  const out = await linkHealthJob({ repo, check, now, wait });

  assert.deepEqual(out, { checked: 2, down: 1, changed: 1, skipped: 0 });
  assert.equal(calls.filter((url) => url === "https://ok.test").length, 1);
  assert.equal(calls.filter((url) => url === "https://dead.test").length, 2, "a first failure is rechecked");
  assert.equal(writes.length, 1, "b had no change, so no write");
  assert.equal(writes[0].id, "a");
  assert.equal(writes[0].updatedAt, updatedAt);
  assert.deepEqual(writes[0].health["https://dead.test"], { up: false, checkedAt: now().toISOString() });
  assert.equal(writes[0].health["https://ok.test"].up, true);
});

test("job: a failure that recovers on recheck is not down; an unknown result keeps the last state", async () => {
  let deadCalls = 0;
  const { repo, writes } = fakeRepo([
    {
      id: "a",
      links: [{ url: "https://flaky.test" }, { url: "https://slow.test" }],
      linkHealth: { "https://slow.test": { up: false, checkedAt: "earlier" } },
    },
  ]);
  const check = async (url: string) => {
    if (url === "https://flaky.test") return deadCalls++ === 0 ? result(false, "HTTP 502") : result(true, "HTTP 200");
    return result(false, "The operation was aborted due to timeout");
  };
  await linkHealthJob({ repo, check, now, wait });

  assert.equal(writes.length, 1);
  assert.equal(writes[0].health["https://flaky.test"].up, true);
  assert.deepEqual(writes[0].health["https://slow.test"], { up: false, checkedAt: "earlier" });
});

test("job: a link removed from the project drops out of its health map", async () => {
  const { repo, writes } = fakeRepo([
    { id: "a", links: [{ url: "https://ok.test" }], linkHealth: { "https://ok.test": { up: true, checkedAt: "x" }, "https://gone.test": { up: false, checkedAt: "x" } } },
  ]);
  await linkHealthJob({ repo, check: async () => result(true, "HTTP 200"), now, wait });
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].health), ["https://ok.test"]);
});

test("embeddable: X-Frame-Options blocks; frame-ancestors must name one of our origins", () => {
  const ours = ["https://sahansachintha.com", "https://sahan.vercel.app"];
  const h = (init: Record<string, string>) => new Headers(init);
  assert.equal(embeddable(h({}), ours), true);
  assert.equal(embeddable(h({ "x-frame-options": "SAMEORIGIN" }), ours), false);
  assert.equal(embeddable(h({ "content-security-policy": "frame-ancestors 'none'" }), ours), false);
  assert.equal(embeddable(h({ "content-security-policy": "frame-ancestors 'self'" }), ours), false);
  assert.equal(embeddable(h({ "content-security-policy": "default-src 'self'; frame-ancestors 'self' https://sahansachintha.com/" }), ours), true);
  assert.equal(embeddable(h({ "content-security-policy": "frame-ancestors https://*.vercel.app" }), ours), true);
  assert.equal(embeddable(h({ "content-security-policy": "frame-ancestors https:" }), ours), true);
  assert.equal(embeddable(h({ "content-security-policy": "frame-ancestors https://evil.sahansachintha.com.test" }), ours), false);
  assert.equal(embeddable(h({ "content-security-policy": "default-src 'self'" }), ours), true);
});

test("job: records whether a link may be embedded, and keeps the last answer when headers are unknown", async () => {
  const { repo, writes } = fakeRepo([
    {
      id: "a",
      links: [{ url: "https://open.test" }, { url: "https://blocked.test" }, { url: "https://slow.test" }],
      linkHealth: { "https://slow.test": { up: true, checkedAt: "earlier", embed: true } },
    },
  ]);
  const check = async (url: string) =>
    url === "https://slow.test"
      ? result(false, "The operation was aborted due to timeout")
      : { ...result(true, "HTTP 200"), headers: new Headers(url === "https://blocked.test" ? { "x-frame-options": "DENY" } : {}) };
  await linkHealthJob({ repo, check, now, wait, origins: ["https://sahansachintha.com"] });

  assert.equal(writes.length, 1);
  assert.equal(writes[0].health["https://open.test"].embed, true);
  assert.equal(writes[0].health["https://blocked.test"].embed, false);
  assert.deepEqual(writes[0].health["https://slow.test"], { up: true, checkedAt: "earlier", embed: true });
});

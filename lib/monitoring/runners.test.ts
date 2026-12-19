import { test, describe, before, after } from "node:test";
import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { createServer as createNetServer, Socket, type Server as NetServer, type AddressInfo } from "node:net";
import { parseMonitorConfig } from "./config";
import {
  runDnsCheck,
  runGithubActionsCheck,
  pinnedGet,
  runHttpCheck,
  runTcpCheck,
  runVercelCheck,
  type DnsResolver,
} from "./runners";
import { assertHttpUrl, isPrivateAddress, resolvePublicAddresses, UnsafeTargetError } from "./ssrf";

// Public-looking address so the SSRF guard passes for the fake hostname.
const PUBLIC = async () => ["8.8.8.8"];

describe("runHttpCheck", () => {
  let server: Server;
  let base = "";

  before(async () => {
    server = createServer((req, res) => {
      switch (req.url) {
        case "/ok":
          res.end("hello keyword-here");
          break;
        case "/bad":
          res.statusCode = 500;
          res.end();
          break;
        case "/missing":
          res.statusCode = 404;
          res.end();
          break;
        case "/redir":
          res.statusCode = 302;
          res.setHeader("location", "/ok");
          res.end();
          break;
        case "/big":
          res.end("x".repeat(300 * 1024) + "keyword-here");
          break;
        default:
          res.statusCode = 404;
          res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.closeAllConnections();
    server.close();
  });

  // Rewrites the fake host to the local server; the guard still sees the public address.
  const check = (path: string, extra: { expectedStatus?: number; keyword?: string } = {}) =>
    runHttpCheck(
      { url: `http://fake.test${path}`, ...extra },
      {
        fetch: (input, init) => globalThis.fetch(String(input).replace("http://fake.test", base), init),
        resolve: PUBLIC,
      },
    );

  test("200 response passes", async () => {
    const r = await check("/ok");
    assert.equal(r.ok, true);
    assert.match(r.message, /^HTTP 200 in \d+ ms$/);
  });

  test("500 response fails", async () => {
    const r = await check("/bad");
    assert.equal(r.ok, false);
    assert.equal(r.message, "HTTP 500");
  });

  test("keyword present passes", async () => {
    assert.equal((await check("/ok", { keyword: "keyword-here" })).ok, true);
  });

  test("keyword missing fails", async () => {
    const r = await check("/ok", { keyword: "missing" });
    assert.equal(r.ok, false);
    assert.equal(r.message, "keyword not found");
  });

  test("expectedStatus 404 passes on a 404 route", async () => {
    assert.equal((await check("/missing", { expectedStatus: 404 })).ok, true);
  });

  test("redirect is followed by the guard and judged on the final response", async () => {
    assert.equal((await check("/redir")).ok, true);
  });

  test("keyword after the 256 KB cap is not found", async () => {
    const r = await check("/big", { keyword: "keyword-here" });
    assert.equal(r.ok, false);
    assert.equal(r.message, "keyword not found");
  });

  test("guard blocks a loopback URL before any fetch", async () => {
    let calls = 0;
    const r = await runHttpCheck(
      { url: "http://127.0.0.1:1/" },
      {
        fetch: async () => {
          calls++;
          throw new Error("should not fetch");
        },
      },
    );
    assert.equal(r.ok, false);
    assert.equal(calls, 0);
    assert.match(r.message, /private/);
  });

  test("redirect into a private address fails and never reaches a second fetch", async () => {
    const urls: string[] = [];
    const r = await runHttpCheck(
      { url: "http://fake.test/start" },
      {
        resolve: PUBLIC,
        fetch: async (input) => {
          urls.push(String(input));
          return new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } });
        },
      },
    );
    assert.equal(r.ok, false);
    assert.deepEqual(urls, ["http://fake.test/start"]);
    assert.match(r.message, /private/);
  });
});

describe("runTcpCheck", () => {
  let server: NetServer;
  let port = 0;

  before(async () => {
    server = createNetServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(() => {
    server.close();
  });

  test("dials the checked address and reports success", async () => {
    const dialed: string[] = [];
    const r = await runTcpCheck(
      { host: "fake.test", port },
      {
        resolve: PUBLIC,
        // Stub dials the real local server so the success path touches a real socket.
        connect: (address) =>
          new Promise<void>((resolve, reject) => {
            dialed.push(address);
            const socket = new Socket();
            socket.once("error", reject);
            socket.connect(port, "127.0.0.1", () => {
              socket.destroy();
              resolve();
            });
          }),
      },
    );
    assert.equal(r.ok, true);
    assert.deepEqual(dialed, ["8.8.8.8"]);
    assert.match(r.message, new RegExp(`^connected to 8\\.8\\.8\\.8:${port} in \\d+ ms$`));
  });

  test("connect error code becomes the message", async () => {
    const r = await runTcpCheck(
      { host: "fake.test", port: 9 },
      {
        resolve: PUBLIC,
        connect: async () => {
          throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        },
      },
    );
    assert.equal(r.ok, false);
    assert.equal(r.message, "ECONNREFUSED");
  });

  test("guard blocks loopback before connecting", async () => {
    const r = await runTcpCheck({ host: "127.0.0.1", port: 9 });
    assert.equal(r.ok, false);
    assert.match(r.message, /private/);
  });
});

describe("runDnsCheck", () => {
  const resolver = (over: Partial<DnsResolver>): DnsResolver => ({
    resolve4: async () => [],
    resolve6: async () => [],
    resolveCname: async () => [],
    resolveMx: async () => [],
    resolveTxt: async () => [],
    ...over,
  });
  const a = (ips: string[]) => resolver({ resolve4: async () => ips });

  test("expected A value matches (trailing dot and case ignored)", async () => {
    const r = await runDnsCheck({ name: "example.com", type: "A", expected: "1.2.3.4." }, { resolver: a(["1.2.3.4"]) });
    assert.equal(r.ok, true);
    assert.equal(r.message, "A: 1.2.3.4");
  });

  test("expected A value that is absent fails", async () => {
    const r = await runDnsCheck({ name: "example.com", type: "A", expected: "9.9.9.9" }, { resolver: a(["1.2.3.4"]) });
    assert.equal(r.ok, false);
  });

  test("no expected value passes on any answer", async () => {
    assert.equal((await runDnsCheck({ name: "example.com", type: "A" }, { resolver: a(["1.2.3.4"]) })).ok, true);
  });

  test("ENOTFOUND becomes a failure with the code as message", async () => {
    const r = await runDnsCheck(
      { name: "nope.example", type: "A" },
      {
        resolver: resolver({
          resolve4: async () => {
            throw Object.assign(new Error("queryA ENOTFOUND"), { code: "ENOTFOUND" });
          },
        }),
      },
    );
    assert.equal(r.ok, false);
    assert.equal(r.message, "ENOTFOUND");
  });
});

// Records the calls so tests can check URL and headers, and never reads a real API.
function stubFetch(status: number, body: unknown, calls: { url: string; headers: Headers }[] = []): typeof fetch {
  return async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
}

describe("runVercelCheck", () => {
  const config = { projectId: "prj_1", teamId: "team_1" };
  const deploy = (state: string) => ({
    deployments: [{ state, url: "app-abc.vercel.app", meta: { githubCommitMessage: "fix: thing\n\nbody" } }],
  });

  test("READY passes, sends the token, and never echoes it", async () => {
    const calls: { url: string; headers: Headers }[] = [];
    const r = await runVercelCheck(config, "SECRET-TOKEN", { fetch: stubFetch(200, deploy("READY"), calls) });
    assert.equal(r.ok, true);
    assert.equal(r.pending, undefined);
    assert.equal(r.message, "READY: fix: thing https://app-abc.vercel.app");
    assert.equal(calls[0].headers.get("authorization"), "Bearer SECRET-TOKEN");
    const url = new URL(calls[0].url);
    assert.equal(url.searchParams.get("projectId"), "prj_1");
    assert.equal(url.searchParams.get("teamId"), "team_1");
    assert.equal(url.searchParams.get("target"), "production");
    assert.ok(!r.message.includes("SECRET-TOKEN"));
  });

  test("BUILDING is pending and ok", async () => {
    const r = await runVercelCheck(config, "SECRET-TOKEN", { fetch: stubFetch(200, deploy("BUILDING")) });
    assert.equal(r.ok, true);
    assert.equal(r.pending, true);
    assert.match(r.message, /^building: /);
  });

  test("ERROR fails", async () => {
    const r = await runVercelCheck(config, "SECRET-TOKEN", { fetch: stubFetch(200, deploy("ERROR")) });
    assert.equal(r.ok, false);
    assert.match(r.message, /^ERROR: /);
    assert.ok(!r.message.includes("SECRET-TOKEN"));
  });

  test("missing token fails without calling the API", async () => {
    let calls = 0;
    const r = await runVercelCheck(config, undefined, {
      fetch: async () => {
        calls++;
        return new Response("{}");
      },
    });
    assert.equal(r.ok, false);
    assert.equal(r.message, "VERCEL_API_TOKEN is not set");
    assert.equal(calls, 0);
  });
});

describe("runGithubActionsCheck", () => {
  const config = { repo: "octo/app", workflow: "ci.yml", branch: "main" };
  const run = (status: string, conclusion: string | null) => ({
    workflow_runs: [{ status, conclusion, head_commit: { message: "ci: add thing\nmore" }, html_url: "https://github.com/octo/app/actions/runs/1" }],
  });

  test("completed success passes, sends auth and encodes the path", async () => {
    const calls: { url: string; headers: Headers }[] = [];
    const r = await runGithubActionsCheck(config, "SECRET-TOKEN", {
      fetch: stubFetch(200, run("completed", "success"), calls),
    });
    assert.equal(r.ok, true);
    assert.equal(r.message, "success: ci: add thing https://github.com/octo/app/actions/runs/1");
    assert.equal(calls[0].headers.get("authorization"), "Bearer SECRET-TOKEN");
    assert.equal(new URL(calls[0].url).pathname, "/repos/octo/app/actions/workflows/ci.yml/runs");
    assert.equal(new URL(calls[0].url).searchParams.get("branch"), "main");
    assert.ok(!r.message.includes("SECRET-TOKEN"));
  });

  test("in_progress is pending and ok", async () => {
    const r = await runGithubActionsCheck(config, "SECRET-TOKEN", { fetch: stubFetch(200, run("in_progress", null)) });
    assert.equal(r.ok, true);
    assert.equal(r.pending, true);
  });

  test("completed failure fails", async () => {
    const r = await runGithubActionsCheck(config, "SECRET-TOKEN", { fetch: stubFetch(200, run("completed", "failure")) });
    assert.equal(r.ok, false);
    assert.match(r.message, /^failure: /);
  });

  test("missing token fails", async () => {
    const r = await runGithubActionsCheck(config, undefined);
    assert.equal(r.ok, false);
    assert.equal(r.message, "GITHUB_MONITOR_TOKEN is not set");
  });
});

describe("isPrivateAddress", () => {
  test("blocks private, loopback, metadata, and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "fd00::1", "fe80::1"]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
  });

  test("allows public addresses", () => {
    assert.equal(isPrivateAddress("8.8.8.8"), false);
    assert.equal(isPrivateAddress("2606:4700:4700::1111"), false);
  });

  test("fails closed on unparseable input", () => {
    assert.equal(isPrivateAddress("not-an-ip"), true);
  });
});

describe("pinnedGet", () => {
  test("connects to the approved address, not to whatever the name resolves to", async () => {
    const server = createServer((req, res) => res.end(`host=${req.headers.host}`));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      // "rebind.invalid" never resolves; only the pinned address can answer.
      const response = await pinnedGet(new URL(`http://rebind.invalid:${port}/`), ["127.0.0.1"], AbortSignal.timeout(5000));
      assert.equal(response.status, 200);
      assert.equal(await response.text(), `host=rebind.invalid:${port}`);
    } finally {
      server.close();
    }
  });
});

describe("pinnedGet edge cases", () => {
  test("a server that never answers fails with the timeout error, and a gzip body is decoded", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/gzip") {
        res.setHeader("Content-Encoding", "gzip");
        res.end(gzipSync("needle in here"));
      }
      // any other path: never answer
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const zipped = await pinnedGet(new URL(`http://x.invalid:${port}/gzip`), ["127.0.0.1"], AbortSignal.timeout(5000));
      assert.equal(await zipped.text(), "needle in here");
      await assert.rejects(
        pinnedGet(new URL(`http://x.invalid:${port}/hang`), ["127.0.0.1"], AbortSignal.timeout(50)),
        (err: Error) => err.name === "TimeoutError",
      );
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("resolvePublicAddresses and assertHttpUrl", () => {
  test("a resolver that never answers fails the check instead of holding the slot", async () => {
    const never = () => new Promise<string[]>(() => undefined);
    await assert.rejects(resolvePublicAddresses("stalled.test", never, 20), UnsafeTargetError);
  });

  test("rejects loopback IP literals, bracketed or not", async () => {
    await assert.rejects(resolvePublicAddresses("127.0.0.1"), UnsafeTargetError);
    await assert.rejects(resolvePublicAddresses("[::1]"), UnsafeTargetError);
  });

  test("rejects a name that resolves to a private address", async () => {
    await assert.rejects(resolvePublicAddresses("example.com", async () => ["10.0.0.5"]), UnsafeTargetError);
  });

  test("returns public addresses", async () => {
    assert.deepEqual(await resolvePublicAddresses("example.com", async () => ["8.8.8.8"]), ["8.8.8.8"]);
  });

  test("rejects non-http schemes and embedded credentials", () => {
    assert.throws(() => assertHttpUrl("file:///etc/passwd"), UnsafeTargetError);
    assert.throws(() => assertHttpUrl("https://user:pw@x.com"), UnsafeTargetError);
  });
});

describe("parseMonitorConfig", () => {
  test("HTTP accepts an https URL", () => {
    assert.equal(parseMonitorConfig("HTTP", { url: "https://example.com" }).ok, true);
  });

  test("HTTP rejects javascript: URLs", () => {
    assert.equal(parseMonitorConfig("HTTP", { url: "javascript:alert(1)" }).ok, false);
  });

  test("TCP defaults port to 443", () => {
    assert.deepEqual(parseMonitorConfig("TCP", { host: "example.com" }), {
      ok: true,
      config: { host: "example.com", port: 443 },
    });
  });

  test("GitHub Actions rejects a repo with spaces", () => {
    assert.equal(parseMonitorConfig("GITHUB_ACTIONS", { repo: "a b/c", workflow: "ci.yml" }).ok, false);
  });
});

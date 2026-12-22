import { Resolver } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, Socket, type LookupFunction } from "node:net";
import { pipeline, Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { DnsConfig, GithubActionsConfig, HttpConfig, TcpConfig, VercelConfig } from "./config";
import { assertHttpUrl, resolvePublicAddresses, UnsafeTargetError } from "./ssrf";
import { clip, type CheckResult } from "./types";

const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;

export type DnsResolver = {
  resolve4(name: string): Promise<string[]>;
  resolve6(name: string): Promise<string[]>;
  resolveCname(name: string): Promise<string[]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
  resolveTxt(name: string): Promise<string[][]>;
};

const defaultResolver: DnsResolver = new Resolver({ timeout: 5000, tries: 2 });

function elapsedMs(started: number): number {
  return Math.round(performance.now() - started);
}

// Every result goes through here so messages are always clipped and latency is always set.
function done(started: number, ok: boolean, message: string, pending = false): CheckResult {
  return {
    ok,
    latencyMs: elapsedMs(started),
    message: clip(message),
    ...(pending ? { pending: true } : {}),
  };
}

// Prefers a system error code (ECONNREFUSED, ENOTFOUND) over a long message.
function errorText(err: unknown): string {
  if (err instanceof UnsafeTargetError) return err.message;
  const e = err as { code?: unknown; cause?: { code?: unknown }; message?: unknown };
  const code = e?.code ?? e?.cause?.code;
  if (typeof code === "string") return code;
  return typeof e?.message === "string" ? e.message : "unknown error";
}

function firstLine(text: string | undefined): string {
  return text?.split("\n")[0]?.trim() || "no commit message";
}

async function readCapped(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { done: finished, value } = await reader.read();
    if (finished) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel();
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, limit));
}

const NULL_BODY_STATUS = new Set([204, 205, 304]);

// Identity is asked for, but some servers compress anyway, and a keyword check reads the body as text.
const DECODERS: Record<string, () => NodeJS.ReadWriteStream> = {
  gzip: createGunzip,
  "x-gzip": createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

/**
 * One GET that connects only to `addresses`, the ones the SSRF guard just
 * approved. `fetch` would resolve the name a second time, and a hostile DNS
 * server can answer that second lookup with an internal address. The URL keeps
 * its hostname, so the Host header and the TLS certificate check are unchanged.
 */
export function pinnedGet(url: URL, addresses: string[], signal: AbortSignal): Promise<Response> {
  const pinned = addresses.map((address) => ({ address, family: isIP(address) }));
  const lookup: LookupFunction = (_host, options, callback) =>
    options.all ? callback(null, pinned) : callback(null, pinned[0].address, pinned[0].family);
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      { method: "GET", signal, lookup, headers: { "User-Agent": "portfolio-monitor", Accept: "*/*", "Accept-Encoding": "identity" } },
      (incoming) => {
        const status = incoming.statusCode ?? 0;
        try {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
          }
          if (NULL_BODY_STATUS.has(status)) {
            incoming.resume();
            resolve(new Response(null, { status, headers }));
            return;
          }
          const decoder = DECODERS[(incoming.headers["content-encoding"] ?? "").trim().toLowerCase()];
          const body = decoder ? (pipeline(incoming, decoder(), () => undefined) as unknown as Readable) : incoming;
          resolve(new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, { status, headers }));
        } catch (err) {
          incoming.destroy();
          reject(err);
        }
      },
    );
    // Same timeout error fetch gives, so the Check message does not read "ABORT_ERR".
    request.once("error", (err) => reject(signal.aborted ? signal.reason : err));
    request.end();
  });
}

export async function runHttpCheck(
  config: HttpConfig,
  deps: { fetch?: typeof fetch; resolve?: (host: string) => Promise<string[]>; timeoutMs?: number } = {},
): Promise<CheckResult> {
  const started = performance.now();
  const signal = AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS);
  // An injected fetch (tests) does its own connecting; the real path is pinned.
  const injected = deps.fetch;
  const get = injected
    ? (url: URL) => injected(url, { method: "GET", redirect: "manual", signal })
    : (url: URL, addresses: string[]) => pinnedGet(url, addresses, signal);
  try {
    let url = assertHttpUrl(config.url);
    let response: Response;
    // Manual redirects so every hop goes through the SSRF guard.
    for (let redirects = 0; ; redirects++) {
      response = await get(url, await resolvePublicAddresses(url.hostname, deps.resolve));
      const location = response.headers.get("location");
      if (response.status < 300 || response.status > 399 || !location) break;
      await response.body?.cancel();
      if (redirects === MAX_REDIRECTS) return done(started, false, "too many redirects");
      url = assertHttpUrl(new URL(location, url).href);
    }

    const { status } = response;
    const statusOk =
      config.expectedStatus !== undefined ? status === config.expectedStatus : status >= 200 && status < 400;
    if (!statusOk || config.keyword === undefined) {
      await response.body?.cancel();
      return statusOk
        ? { ...done(started, true, `HTTP ${status} in ${elapsedMs(started)} ms`), headers: response.headers }
        : done(started, false, `HTTP ${status}`);
    }

    const body = await readCapped(response, MAX_BODY_BYTES);
    if (!body.includes(config.keyword)) return done(started, false, "keyword not found");
    return done(started, true, `HTTP ${status} in ${elapsedMs(started)} ms`);
  } catch (err) {
    return done(started, false, errorText(err));
  }
}

function connectOnce(address: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const timer = setTimeout(() => socket.destroy(new Error("timeout")), TIMEOUT_MS);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve();
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    });
    socket.connect(port, address);
  });
}

export async function runTcpCheck(
  config: TcpConfig,
  deps: {
    resolve?: (host: string) => Promise<string[]>;
    connect?: (address: string, port: number) => Promise<void>;
  } = {},
): Promise<CheckResult> {
  const started = performance.now();
  try {
    // Dial the address we checked, not the hostname, so DNS cannot change between check and connect.
    const [address] = await resolvePublicAddresses(config.host, deps.resolve);
    await (deps.connect ?? connectOnce)(address, config.port);
    return done(started, true, `connected to ${address}:${config.port} in ${elapsedMs(started)} ms`);
  } catch (err) {
    return done(started, false, errorText(err));
  }
}

async function lookupRecords(resolver: DnsResolver, config: DnsConfig): Promise<string[]> {
  const { name } = config;
  switch (config.type) {
    case "A":
      return resolver.resolve4(name);
    case "AAAA":
      return resolver.resolve6(name);
    case "CNAME":
      return resolver.resolveCname(name);
    case "MX":
      return (await resolver.resolveMx(name)).map((m) => `${m.priority} ${m.exchange}`);
    case "TXT":
      return (await resolver.resolveTxt(name)).map((chunks) => chunks.join(""));
  }
}

const normalizeDns = (value: string) => value.trim().replace(/\.$/, "").toLowerCase();

export async function runDnsCheck(
  config: DnsConfig,
  deps: { resolver?: DnsResolver } = {},
): Promise<CheckResult> {
  const started = performance.now();
  try {
    const answers = await lookupRecords(deps.resolver ?? defaultResolver, config);
    if (answers.length === 0) return done(started, false, `no ${config.type} records`);
    const shown = answers.slice(0, 3).join(", ");
    if (config.expected) {
      const want = normalizeDns(config.expected);
      if (!answers.some((a) => normalizeDns(a) === want)) {
        return done(started, false, `${config.type}: ${shown} (expected ${config.expected})`);
      }
    }
    return done(started, true, `${config.type}: ${shown}`);
  } catch (err) {
    return done(started, false, errorText(err));
  }
}

type VercelDeployment = {
  state?: string;
  readyState?: string;
  url?: string;
  meta?: { githubCommitMessage?: string };
};

export async function runVercelCheck(
  config: VercelConfig,
  token: string | undefined,
  deps: { fetch?: typeof fetch } = {},
): Promise<CheckResult> {
  const started = performance.now();
  if (!token) return done(started, false, "VERCEL_API_TOKEN is not set");
  try {
    const url = new URL("https://api.vercel.com/v6/deployments");
    url.searchParams.set("projectId", config.projectId);
    url.searchParams.set("target", "production");
    url.searchParams.set("limit", "1");
    if (config.teamId) url.searchParams.set("teamId", config.teamId);

    const response = await (deps.fetch ?? globalThis.fetch)(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return done(started, false, `Vercel API HTTP ${response.status}`);

    const body = (await response.json()) as { deployments?: VercelDeployment[] };
    const deployment = body.deployments?.[0];
    if (!deployment) return done(started, false, "no production deployments");

    const state = deployment.state ?? deployment.readyState ?? "unknown";
    const commit = firstLine(deployment.meta?.githubCommitMessage);
    const href = deployment.url && !/^https?:\/\//.test(deployment.url) ? `https://${deployment.url}` : deployment.url;
    const label = `${commit} ${href ?? ""}`;

    if (state === "READY") return done(started, true, `READY: ${label}`);
    if (state === "BUILDING" || state === "QUEUED" || state === "INITIALIZING") {
      return done(started, true, `building: ${label}`, true);
    }
    if (state === "ERROR" || state === "CANCELED") return done(started, false, `${state}: ${label}`);
    return done(started, false, `state ${state}`);
  } catch (err) {
    return done(started, false, errorText(err));
  }
}

type GithubRun = {
  status: string | null;
  conclusion: string | null;
  head_commit?: { message?: string };
  html_url?: string;
};

export async function runGithubActionsCheck(
  config: GithubActionsConfig,
  token: string | undefined,
  deps: { fetch?: typeof fetch } = {},
): Promise<CheckResult> {
  const started = performance.now();
  if (!token) return done(started, false, "GITHUB_MONITOR_TOKEN is not set");
  try {
    const [owner, repo] = config.repo.split("/");
    const url = new URL(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` +
        `/actions/workflows/${encodeURIComponent(config.workflow)}/runs`,
    );
    url.searchParams.set("per_page", "1");
    if (config.branch) url.searchParams.set("branch", config.branch);

    const response = await (deps.fetch ?? globalThis.fetch)(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "portfolio-monitor",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return done(started, false, `GitHub API HTTP ${response.status}`);

    const body = (await response.json()) as { workflow_runs?: GithubRun[] };
    const run = body.workflow_runs?.[0];
    if (!run) return done(started, false, "no runs");

    const commit = firstLine(run.head_commit?.message);
    const label = run.html_url ? `${commit} ${run.html_url}` : commit;
    if (run.status !== "completed") return done(started, true, `building: ${label}`, true);
    if (run.conclusion === "success") return done(started, true, `success: ${label}`);
    return done(started, false, `${run.conclusion}: ${label}`);
  } catch (err) {
    return done(started, false, errorText(err));
  }
}

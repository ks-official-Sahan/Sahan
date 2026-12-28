import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const NULL_BODY_STATUS = new Set([204, 205, 304]);

/**
 * How long one address may take to connect before the next is tried. Node's default is 250 ms,
 * and a host with an A and an AAAA record that is one slow round trip away fails with ETIMEDOUT:
 * the IPv4 attempt is dropped at 250 ms and the IPv6 one has no route on the server.
 */
const CONNECT_ATTEMPT_MS = 3_000;
/** Time for all connect attempts together: under the shortest caller deadline (5 s, lib/webhooks/policy.ts), so the last address is still tried. */
const CONNECT_BUDGET_MS = 4_000;

/** One address's share of the connect budget: 3 s for one address, 2 s each for an A and an AAAA record, less for more. Node's floor is 10 ms. */
export function connectAttemptMs(addressCount: number): number {
  return Math.max(10, Math.min(CONNECT_ATTEMPT_MS, Math.floor(CONNECT_BUDGET_MS / Math.max(1, addressCount))));
}

// Identity is asked for, but some servers compress anyway, and callers read the body as text.
const DECODERS: Record<string, () => NodeJS.ReadWriteStream> = {
  gzip: createGunzip,
  "x-gzip": createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

/**
 * A request that connects only to `addresses`, the ones the SSRF guard
 * (ssrf.ts) just approved. `fetch` would resolve the name a second time, and a
 * hostile DNS server can answer that second lookup with an internal address.
 * The URL keeps its hostname, so the Host header and the TLS certificate check
 * are unchanged. Redirects are never followed: the 3xx is the answer.
 */
export async function pinnedFetch(addresses: string[], input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
  signal?.throwIfAborted();
  // Request turns every body and header form fetch accepts into plain bytes and headers.
  const outgoing = new Request(input, { ...init, signal: null });
  // A stream whose length the caller states is sent as it arrives: it may be too large to hold.
  const stream = init.body instanceof ReadableStream && outgoing.headers.has("content-length") ? Readable.fromWeb(outgoing.body as Parameters<typeof Readable.fromWeb>[0]) : null;
  const body = outgoing.body && !stream ? Buffer.from(await outgoing.arrayBuffer()) : null;
  signal?.throwIfAborted();
  const headers = Object.fromEntries(outgoing.headers);
  headers["accept-encoding"] ??= "identity";
  if (body) headers["content-length"] = String(body.byteLength);

  const url = new URL(outgoing.url);
  const pinned = addresses.map((address) => ({ address, family: isIP(address) }));
  const lookup: LookupFunction = (_host, options, callback) =>
    options.all ? callback(null, pinned) : callback(null, pinned[0].address, pinned[0].family);

  // No shared agent: a pooled socket for this name may belong to an older address.
  // A variable, since the http types leave out the socket option that Node passes on to net.connect.
  const options = { method: outgoing.method, headers, lookup, agent: false, autoSelectFamilyAttemptTimeout: connectAttemptMs(pinned.length) };

  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      options,
      (incoming) => {
        const status = incoming.statusCode ?? 0;
        try {
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value !== undefined) responseHeaders.set(name, Array.isArray(value) ? value.join(", ") : value);
          }
          if (NULL_BODY_STATUS.has(status)) {
            incoming.resume();
            resolve(new Response(null, { status, headers: responseHeaders }));
            return;
          }
          const decoder = DECODERS[(incoming.headers["content-encoding"] ?? "").trim().toLowerCase()];
          const stream = decoder ? (pipeline(incoming, decoder(), () => undefined) as unknown as Readable) : incoming;
          onAbort = () => void incoming.destroy(signal?.reason);
          resolve(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers: responseHeaders }));
        } catch (err) {
          incoming.destroy();
          reject(err);
        }
      },
    );
    // The signal's own reason reaches the caller, as with fetch, before and during the body.
    let onAbort = (): void => void request.destroy(signal?.reason);
    const abort = () => onAbort();
    signal?.addEventListener("abort", abort, { once: true });
    request.once("close", () => signal?.removeEventListener("abort", abort));
    request.once("error", reject);
    // pipeline destroys the request when the stream fails, so a cut-off body never looks complete.
    if (stream) pipeline(stream, request, (error) => error && reject(error));
    else request.end(body ?? undefined);
  });
}

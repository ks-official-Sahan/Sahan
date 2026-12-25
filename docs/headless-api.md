# Public content API

The read-only API is versioned under `/api/content/v1`. It returns published CMS content only; draft and preview data are never available here. The API has wildcard CORS because these responses are public and do not accept credentials.

Agents discover it through `/.well-known/api-catalog` (RFC 9727) and the home page's `Link` header. Its OpenAPI description is the hand-written `public/openapi.json`: update it whenever an endpoint, parameter or response shape here changes.

## Pages

```http
GET /api/content/v1/pages/home
```

The response shape is `{ "apiVersion": 1, "data": { ...page sections } }`. Valid page slugs are `home`, `about`, `works`, `updates`, and `contact`.

## Posts

```http
GET /api/content/v1/posts?limit=20
GET /api/content/v1/posts?limit=20&cursor=<opaque-cursor>
GET /api/content/v1/posts/my-post-slug
```

The list response is `{ "apiVersion": 1, "data": { "items": [...], "nextCursor": "..." | null } }`. `limit` defaults to 20 and is capped at 50. Pass `nextCursor` back unchanged to read the next page. Posts are ordered by effective publication time; a scheduled post becomes public when its `publishAt` time is due, within the server cache's five-minute revalidation window if its cached page was built earlier. Article detail reads use the unique slug index, so they do not scan the full post list.

Post detail responses contain sanitized HTML and its plain-text form. A post marked `noindex` remains publicly readable by slug and may appear in the list, but it stays out of search indexing, RSS, and the sitemap.

## Collections

```http
GET /api/content/v1/projects
GET /api/content/v1/experience
GET /api/content/v1/services
GET /api/content/v1/skills
```

Each response uses `{ "apiVersion": 1, "data": [...] }`. Project and
experience arrays contain published entries in CMS order. Service and skill
responses contain groups with published entries only and follow configured
order. Services include their icon key and optional completion summary; skills
include their icon key, display colors, type, and fill/stroke variant. These
responses omit draft flags, database timestamps, and audit metadata. Existing
row IDs remain available where consumers need stable record identity.

## Caching and errors

Successful responses use `s-maxage=3600` with `stale-while-revalidate=300` (`/posts` uses `s-maxage=60`, because a scheduled post appears there when its time comes) and carry a strong `ETag`. Send it back as `If-None-Match` to get a bodiless `304` when nothing changed. Publishing in the CMS purges the cached copies at once.

Every response also carries `Server-Timing: app;dur=<ms>, cache;desc="redis-hit=N redis-miss=N load=N"`, the handler's time and the cache events of that request (`load` counts reads that reached the database; all zeros means the data cache answered). A response served from the CDN shows the timing of the request that filled it.

Only documented query parameters are accepted (`limit` and `cursor` on `/posts`, none elsewhere). Any other parameter returns `400`, so cache-busting suffixes cannot bypass the CDN. Malformed input returns `400`; missing content returns `404` (never cached); deep cursor pages are rate-limited per IP (`429` with `Retry-After` and `RateLimit-Policy`/`-Limit`/`-Remaining`/`-Reset`); a data-store failure returns `503` with `Retry-After`.

Clients should treat `apiVersion` as the response schema version and keep cursors opaque. A breaking response change gets a new URL version.

## Webhooks

An admin with `manageSettings` adds endpoints at `/admin/webhooks`. Each endpoint gets a signing secret (`whsec_...`), shown once. The site stores it encrypted, and "Rotate secret" replaces it.

**Events.** `content.changed` is sent after every publish, edit or delete that refreshes the public site. Its `data` lists the cache `tags` and public `paths` that were refreshed, so a consumer can refresh the same things. `webhook.ping` is sent only by the "Send test" button.

```json
{ "id": "6f1c...", "type": "content.changed", "createdAt": "2026-10-10T12:00:00.000Z",
  "data": { "tags": ["blog:list", "blog:post:hello"], "paths": ["/updates", "/updates/hello"] } }
```

**Headers.**

- `X-Sahan-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is HMAC-SHA256 of `` `${t}.${rawBody}` `` with the endpoint secret.
- `Idempotency-Key`: the same value on every retry of one delivery. Store it and drop repeats.
- `X-Sahan-Event` and `X-Sahan-Delivery`.

**Checking a request (Node).** Use the raw body, before any JSON parsing:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret: string, rawBody: string, header: string | null, toleranceS = 300): boolean {
  const parts = Object.fromEntries((header ?? "").split(",").map((p) => p.trim().split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1 || Math.abs(Date.now() / 1000 - t) > toleranceS) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

**Delivery.**

- Answer with any 2xx within 5 seconds. The response body is ignored.
- Redirects are not followed, and a 3xx counts as a failure.
- A failed delivery is retried once a few seconds later. Further retries happen in the daily housekeeping cron, up to 6 attempts. An admin can retry any delivery from the page.
- URLs must be https, and the host must resolve to public addresses only. This is checked again before every send.

## GitHub feed

`GET /api/github/v1` returns the owner's GitHub profile, repositories, recent activity and contribution calendar, filtered by the choices made at `/admin/api-clients`. It is for the owner's other sites, so every request must be signed by an API client. An unsigned or wrongly signed request gets `401 {"error":"Unauthorized."}`, the same body for every reason (an unknown key answers slightly faster, since there is no secret to check; key ids are 96-bit random, so this does not help guess one). A caller without credentials should fall back to GitHub's public API.

**Clients.** An admin with `manageSettings` creates a client at `/admin/api-clients`. It gets a public key id (`ak_...`) and a secret (`ask_...`), shown once. The site stores the secret encrypted with `INTERNAL_SIGNING_SECRET`. Rotating replaces it: with an overlap the old secret stays valid for 24 hours beside the new one, without one it stops on the next request. "Revoke" deletes the client, also from the next request.

**Signing.** Send two headers:

- `X-Sahan-Key: <key id>`
- `X-Sahan-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is HMAC-SHA256 with the secret over `` `${t}.${canonical}` ``.

`canonical` is `METHOD\npath\nquery`, where the query is the sorted, URL-encoded `key=value` pairs joined by `&`. With no query string it is `GET\n/api/github/v1\n`. A signature older than 5 minutes fails, so keep the caller's clock in sync. The secret itself never travels.

```ts
import { createHmac } from "node:crypto";

export async function fetchGitHubFeed(keyId: string, secret: string) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", secret).update(`${t}.GET\n/api/github/v1\n`).digest("hex");
  const res = await fetch(`${process.env.PORTFOLIO_URL}/api/github/v1`, { // e.g. https://sahansachintha.vercel.app
    headers: { "X-Sahan-Key": keyId, "X-Sahan-Signature": `t=${t},v1=${v1}` },
    next: { revalidate: 3600 },
  });
  if (!res.ok) return null; // fall back to GitHub's public API
  return res.json();
}
```

Keep the key id and secret in server-only environment variables on the calling site. Never sign in the browser.

**Response.** Field names follow GitHub's REST API so an existing consumer can switch with few changes:

- `user`: `login`, `name`, `html_url`, `avatar_url`, `bio`, `followers`, `following`, `public_repos`, `private_repos` (null without a token).
- `repos`: `id`, `name`, `html_url` (null for a private repo), `description`, `language`, `topics`, `stargazers_count`, `forks_count`, `updated_at`, `pushed_at`, `private`, `fork`, `archived`, `featured`. Featured repos come first in the chosen order, then the rest by last push.
- `events`: `id`, `type`, `repo.name` (null for a private event), `created_at`, `private`.
- `contributions`: `{ total, weeks: [[{ date, count }]] }`, or null without a token.
- `source` (`"token"` or `"public"`) and `generated_at`.

**Visibility.** Private repos are hidden until the admin ticks "Show" for each one, and a shown private repo never carries a link. Private events appear only when "Show private events" is on, and always as "a private repository": no repo name. Hidden repos and their public events are left out.

**Per-client choices and packages.** Each client reads its own view of the feed. A new client follows the site's repository choices; under Configure in the admin it can be given its own (which repositories are shown, which private ones, the featured order, and whether events are included). Choices never change the shape of the response, only which entries are in it.

A client with "Show npm packages" switched on also gets a `packages` array. The field is additive: it is absent only when the client has packages off, or when no usable copy of the npm data exists. When npm cannot be reached, the last good copy (up to 7 days old) is still included. Treat a missing `packages` as "none" and never as an error. A GitHub answer is never withheld because npm is down.

```json
"packages": [
  {
    "name": "@sahan-sac/auth-kit",
    "version": "0.15.0",
    "description": "...",
    "npm_url": "https://www.npmjs.com/package/@sahan-sac/auth-kit",
    "repository_url": "https://github.com/owner/repo",
    "weekly_downloads": 120,
    "published_at": "2026-12-19T00:00:00.000Z",
    "featured": true
  }
]
```

Featured packages come first in the order chosen, then the rest by weekly downloads. The list is read from the public npm registry (no token) and refreshed hourly.

**Caching and limits.** The site fetches GitHub at most once an hour ("Refresh GitHub and npm data" in the admin fetches again on the next request). Responses are `Cache-Control: private, no-store`, so cache on the calling site. Each client may make 30 requests a minute and each IP 60; over that is `429` with `Retry-After`. Every signed answer carries `RateLimit-Policy` (`30;w=60`), `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds) for the key, so the calling site can slow down before it is refused. Every answer, refusals included, carries `X-Request-Id`: send your own (8–128 characters of letters, digits, `.`, `_`, `:`, `-`) to have it echoed, or quote the one you got when reporting a problem. If the shared rate limiter cannot be reached, each server instance counts on its own until it can, so the limits still apply. If GitHub cannot be reached, the last good copy (up to 7 days old) is served instead, and `generated_at` says when it was fetched; only with no copy at all is the answer `503` with `Retry-After: 300`. In maintenance mode this endpoint answers `503` with an HTML maintenance page, so the calling site should check the status before parsing JSON and fall back on any non-200.

**Token.** Without `GITHUB_TOKEN` the feed holds only public repos and events and no contribution calendar. For private data, set `GITHUB_TOKEN` to a classic token of the owner's account with `repo` scope. That scope also allows writes, so treat the token as a full credential; the site only ever reads with it, and only sends it to `api.github.com`. A fine-grained token has not been tested here.

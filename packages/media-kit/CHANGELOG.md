# @sahan-sac/media-kit

## 0.7.2

### Patch Changes

- b4e955f: Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.

## 0.7.1

### Patch Changes

- f0464ef: `openObject` returns `bytes: null` for a compressed response, whose length is not the length of the unpacked body.

## 0.7.0

### Minor Changes

- ba39de6: Copy stored files between accounts: open an object as a stream, put a stream into a bucket, and let Cloudinary fetch a file from an address.

## 0.6.0

### Minor Changes

- 8214aa0: Videos, listings and a chosen account.
  
  - MP4 and WebM up to 100 MB are the `VIDEO` kind (`MEDIA_CONFIG.videos`). `validateMediaUpload` now accepts them: check the kind yourself where you take images or documents only.
  - `CloudinaryClient.getAsset` and `deleteAsset` take a resource type, `image` by default. PDFs stay `image`; audio is `video`.
  - `CloudinaryClient.listAssets` returns one page of the assets under a prefix, with the next cursor.
  - `uploadToMediaLibrary` takes `accountId`, sent to the sign route as `account`. It then never tries another account.
  - `RegisterUpload` gets the Cloudinary resource type as an optional fifth argument.
- 2411afe: Media accounts can be saved by your app, not only set in the environment.
  
  - `./build-account`: `ACCOUNT_FIELDS` and `buildStorageAccount` check saved values and build a `StorageAccount` for Cloudinary, R2, AWS S3 or another S3 service. There is no limit on the number of accounts.
  - `./seal`: AES-256-GCM sealing of the secret fields, with a current and a previous key.
  - `./accounts` also exports `parseCloudinaryUrl`, `httpsBase`, `ACCOUNT_ID`, `BUCKET_NAME` and `REGION_NAME`.
  - `uploadCandidates` and `withFailover` return the account type they were given.
  - `MediaKind` has a new value, `AUDIO`. A `switch` that lists every kind needs a case for it.
  - `storageAccountsFromEnv` is unchanged, with its limit of 10 accounts per service.
- 780dc74: New `/usage` subpath: Cloudinary plan usage, bucket storage measured in resumable steps, account-wide R2 storage and operations from Cloudflare's analytics, and cap evaluation (warning from 80%, full from 95%).

## 0.5.0

### Minor Changes

- 0061870: `CloudinaryClient.getAsset` returns `null` only when Cloudinary answers 404. Any other failure (an outage, a timeout, a rate limit, a refused key) now throws a `StorageError` with its `kind`, as the bucket client already does, so an outage no longer reads as a missing file. Callers that treated `null` as "could not read" should catch the error.

## 0.4.3

### Patch Changes

- 82448cb: Package metadata names the author and links to https://sahansachintha.vercel.app. No code changes.

## 0.4.2

### Patch Changes

- 865bb94: Released through npm Trusted Publishing, so each version carries a provenance statement naming the workflow that built it. No code change.

## 0.4.1

### Patch Changes

- 65eaa15: `CloudinaryClient.getAsset` now calls `resources/image/upload/<public_id>`. It called `resources/image/<public_id>`, which Cloudinary answers with 404, so every lookup returned null and direct uploads to a Cloudinary account could not be confirmed.

## 0.4.0

### Minor Changes

- 261dbc3: Bucket helpers `listObjects` (one ListObjectsV2 page, with prefixes and a continuation token) and `getObject` (an object's bytes, or null when it is missing), signed like the existing HEAD, PUT and DELETE calls.

## 0.3.1

### Patch Changes

- dcc2a43: Every export also has a `default` condition, so a CommonJS loader such as Next.js's `next.config.ts` can load it (Node 20.19+ and 22.12+ load the ESM build through `require(esm)`). A template can now build `images.remotePatterns` from `@sahan-sac/media-kit/accounts`; with 0.3.0 that import failed with ERR_PACKAGE_PATH_NOT_EXPORTED. `engines.node` is now `^20.19.0 || >=22.12.0`, the versions with `require(esm)`, so no supported Node version gets ERR_REQUIRE_ESM from that condition.

## 0.3.0

### Minor Changes

- 35bc5c3: Add multi-provider storage: AWS S3 and Cloudflare R2 next to Cloudinary, up to 10 accounts per provider in one priority order.
  
  - `accounts`: reads numbered `MEDIA_ACCOUNT_<n>_*` env slots (plus the legacy `CLOUDINARY_*` variables) into a typed registry with stable ids, soft caps and read-only accounts; problems are reported by variable name, never by value.
  - `storage`: `classifyFailure` sorts provider errors into quota, rate-limited, unavailable, auth and rejected; `uploadCandidates` and `withFailover` move an upload to the next account only when that is safe, and mark an account full only on a real quota error.
  - `bucket`: presigned browser uploads plus HEAD, PUT and DELETE for S3 and R2 over plain `fetch`, with per-call credentials and timeouts.
  - `sigv4`: dependency-free AWS Signature Version 4 header signing and URL presigning, checked against AWS's published examples.
- 168caa4: The browser upload client now works with every storage account and fails over between them.
  
  - `uploadToMediaLibrary` sends the file's name and size to the sign route, uploads to whichever account it picks (Cloudinary, or a presigned PUT to an S3 or R2 bucket), and asks for the next account when one is full, busy, down or refusing its keys, up to 5 accounts. A file the account itself refuses is not retried. `RegisterUpload` gets an optional fourth `accountId` argument.
  - `config`: `contentTypeFor(format)`, the Content-Type a stored file is served with, chosen from the extension.
  - `accounts`: `deliveryPatterns` (for `images.remotePatterns`), `uploadOrigins` (for CSP `connect-src`) and `bucketApiBase`.
  - `env`: `MEDIA_FULL_TTL_S`, how long an account that answered "full" is skipped.

## 0.2.1

### Patch Changes

- 5e7f3cb: The build shares modules between subpaths (code splitting) instead of copying them into each one. Before, a class imported from two subpaths was two different classes, so `instanceof` failed (for example `EmailGuardError` from `@sahan-sac/email-kit/guards` against an error thrown through `./layout`), and module-level state such as caches existed once per subpath.

## 0.2.0

### Minor Changes

- c2cc383: Site-specific values are now options with neutral defaults. blog-kit: `BlogAiDeps.site` (a `BlogSiteProfile`: description, allowed internal links, call-to-action paths) feeds every prompt, `realBlogDeps(env, site)` takes it, inline image tokens are `ai-image://N`, and `draftStorageKey(id, prefix)` takes a key prefix (default "admin"). chat-kit: `ChatSite` gains optional `kind`, `scope` and `linkExample` (default wording says "site"), and `CHAT_VISITOR_COOKIE` defaults to "chat_vid". media-kit: `MEDIA_CONFIG.uploadFolder` is removed; the upload folder is the app's own constant.

## 0.1.0

### Minor Changes

- b620f44: First release: Cloudinary config, upload and format validation, HMAC URL and upload signing, delivery URL transforms, a browser upload client and a typed CloudinaryClient. The database-backed service and audit trail stay in the host app. Licensed Apache-2.0.

# @sahan-sac/analytics-kit

## 0.2.3

### Patch Changes

- b4e955f: Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.

## 0.2.2

### Patch Changes

- 82448cb: Package metadata names the author and links to https://sahansachintha.vercel.app. No code changes.

## 0.2.1

### Patch Changes

- 865bb94: Released through npm Trusted Publishing, so each version carries a provenance statement naming the workflow that built it. No code change.

## 0.2.0

### Minor Changes

- 20e54ec: Count days on the owner's calendar and keep 404s out of the numbers. `createAnalyticsStore` takes a `timeZone` (IANA, default UTC); day buckets and the daily visitor salt share that boundary, days are stepped on the calendar so daylight-saving changes never skip or repeat one, and an unknown zone falls back to UTC with a warning. New `dayIn()` and `validTimeZone()` helpers, and `lastDays()` takes an optional zone. The browser beacon gains `ignorePageView(path)` for not-found pages and now sends a view one microtask later so that call can land in the same render.

## 0.1.0

### Minor Changes

- a5338fe: First release: cookieless page-view analytics on Upstash Redis. It provides an anonymous daily visitor id, a pipelined store with a single-round-trip dashboard read, a Web-standard `createCollectHandler` endpoint and a `trackPageView` browser beacon. Do Not Track, Global Privacy Control and bots are respected.

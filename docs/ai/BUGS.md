# Bug ledger: hallucinations, edge-case regressions, fixes.

Last updated: 2026-12-31

Rule: one row per fix. Record the AI-caused part in the "AI hallucination?" column (yes / no / not checked). Hashes must exist in `git log`; write "uncommitted" otherwise.

## Known open issues

- On 2026-12-31 Neon stopped the primary database at 110% of its compute hours. The watchdog reports usage since `CRON_SECRET` was added to GitHub that day. About 70% of the database wakes came at times no scheduled job explains; the cause is not known. Look at `pg_stat_statements` and the other apps on that database.
- pnpm 12 refuses to run scripts here (`ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`): it no longer reads the `pnpm` field of `package.json`. The one override (`mysql2`) is already in `pnpm-workspace.yaml` too, and both copies must stay: Vercel installs with pnpm 9. Use pnpm 9 here, or set `pnpm_config_verify_deps_before_run=false` for a run.
- Portfolio 4.4.0: the "not found" page and the chatbot's redaction word list use the code defaults, not the published Site-wide details.
- At 200% browser text size the admin header is wider than the page, also with ordinary names.
- `/admin/works/projects` and `/works` render every project at once: about 14,000 elements at 120 projects.
- `next dev` prints the arguments of Server Actions in the terminal, so a credential typed into a local admin form shows there. Production does not. `logging.serverFunctions: false` in `next.config.ts` would stop it.
- Portfolio 4.1.0: a rollback to 4.0.0 after "Sync site files" can delete a site photo's only original, and the library may fail on music rows. See `docs/ai/ROLLBACK.md`, section 9.
- Portfolio 4.1.0: a server keeps the list of Media accounts for up to 30 seconds, so another server may use an old setting for that long.
- Portfolio 4.1.0: a page that was open before an account was added keeps its old content policy. Previews from the new address show after a full reload.
- Portfolio 4.1.0: Cloudflare's R2 analytics cover the whole Cloudflare account and are not billing figures. Operations near the free limit show a warning only.
- Portfolio 4.1.0: whether a browser may upload to a Supabase bucket is not documented by Supabase. The connection test shows it.
- Portfolio 4.2.0: each moved file searches all saved content for its address once. This is fine for hundreds of files. For many thousands, search once for a group of files.
- Portfolio 4.2.0: restoring a backup from before a move brings back addresses whose old copies may be deleted. Make a backup after a large move.
- Portfolio 4.2.0: without QStash, a move that has to wait (a file to try again, or a resting database) goes on only while its page is open, and once a day.
- Portfolio 4.2.0: a file purged from the trash in the same second as its move switches can leave its new copy on the new account. Nothing on the site uses it; delete it at the service.
- Portfolio 4.2.0: an old address saved late in blog topics, draft answers, leads or monitoring notes is corrected by the clean-up after 7 days, not at the save. Saved after that clean-up, it stays broken until someone corrects it.
- Portfolio 4.2.0: a file whose upload began before "Empty account" and ended after it stays on that account. The account cannot be removed while it holds a file; empty it again.
- The skill cylinder on `/about` needs CSS scroll timelines. Browsers without them show the same grid flat, with the same height and buttons.
- Portfolio 2.5.0 was checked in Chromium with touch emulation only, not in Safari and not on a real phone.
- AI release 1 (`feat/ai-core-1`): a provider key added to the environment after the release looks like an existing provider to the prompt-training rule, so chat may use it. Overview warns about it; it is not blocked.
- AI release 1: the Activity period and view links (`analyticsHref`, `app/admin/(panel)/ai/activity/analytics.tsx`) drop the log filters. The "Older attempts" link drops the period and view.
- AI release 1: while a provider incident is open, requests still try that provider. This is by design: the incident is shown, and the next success closes it.
- AI release 1: a partly failed alert email may be sent again. Its alert state is put back when the send fails, so the next pass tries again.
- Blog release 2 (`feat/blog-kit-2`): a one-click post does not store its Post sources, so the claims check sees only its links.
- Blog release 2: a post that is not saved yet has no private-source check and no no-training limit. Both start with the first save.
- Blog release 2: a section that names a private source is saved in the draft and flagged, not refused. This follows ticket 157; the owner may choose otherwise.
- Blog release 2: the check before publishing does not look at the canonical URL. A broken-link finding shows the link itself, also when it is a private one.
- Blog release 2: two people who start the first step of the same topic at the same moment may both ask the AI for an Outline. Only one is saved.
- Blog release 2: a topic whose stored sources hold an unknown kind loses all of them when read. A topic may keep a link to a post that was deleted.
- Blog release 2: a continued topic skips the Provider check, so it can start and then fail. A crash between claiming and sending the result email loses that email.
- Blog release 2: a repository made private on GitHub may be offered as a public source until the hourly snapshot refreshes.
- Blog release 2: no browser test covers the private-source warning, a developer choosing a private source in steps, or a published post that refuses a restore.
- Chatbot release 3 (`feat/chat-kit-2`): a question in another language than English may count as unanswered, because its words match nothing.
- Chatbot release 3: guidance or personality text under 60 letters and digits, or translated by the model, can still be repeated to a visitor. Never put a secret in it.
- Chatbot release 3: redaction works by pattern. A name with no introduction can reach Voyage. Phone numbers without `+` and text in unusual ciphers can pass the reply filter.
- Chatbot release 3: a caller with many network addresses, or one that collects cookies, gets a separate allowance for each. The site-wide daily limit still holds. Turnstile before the first message is the next step if it happens.
- Chatbot release 3: a gateway that refuses streaming gets no second request; the next model answers. Streamed replies try models one at a time, with no parallel second try.
- Chatbot release 3: a request that is cancelled keeps its full strict-limit reservation. A refusal by Claude after its first sentence shows as cut short.
- Chatbot release 3: the closeness limit for Voyage (0.4) is an estimate, and every vector is read for each question. Measure both on real questions.
- Chatbot release 3: with two open tabs, a contact form links to the newest conversation. Deleting a lead unlinks its conversation, which may then expire.
- Chatbot release 3: the weekly job uses the normal Provider rules, not the no-training rule.
- Chatbot release 3: cancelling and streaming were not tested on Vercel, nor with a real Provider or Voyage.
- Previews and production share Redis keys (`sahan:`) when they use the same Upstash database. A separate prefix is not the fix: previews would lose the IP allow list that `proxy.ts` reads there. Give previews their own database.
- The limits on page-view counting are per server instance, not shared. A shared limit would spend the Redis commands it is there to protect.
- The public posts list API stays cached for 60 seconds, not an hour: a scheduled post appears there when its time comes, and no save happens then to purge it.
- Portfolio 2.4.0: without the GitHub Actions secret `CRON_SECRET`, a QStash outage is noticed once a day, by the Vercel cron, and not each hour.
- Portfolio 2.4.0: from 80% of Neon's free limits the site works without the database, but only when the watchdog reports the usage, which needs `CRON_SECRET` in GitHub. Not tried on the live site: the behaviour at rest is covered by unit tests with fakes, and the queue by one test on a real local database (`lib/neon/outbox.db.test.ts`, run by hand).
- At rest: search with Voyage waits (text search answers); a held form entry shows in the admin up to two hours late; a post scheduled by a path that does not call `notePostDue` can publish up to 110 minutes late; an open admin tab keeps the database awake (about 120 reads an hour).
- Held writes are sealed with `INTERNAL_SIGNING_SECRET`: changing it while writes wait loses them. Settings, Database limits shows the count.
- Portfolio 2.4.0: site photos have no second copy. When Cloudinary does not answer, visitors see the blurred preview and the music does not play.

## Ledger

| Date | Hash | Area | What broke | Fix | AI hallucination? |
| --- | --- | --- | --- | --- | --- |
| 2026-12-31 | `fix/sign-in-database-down` | admin sign-in | Neon stopped the database at its quota (`53000`). Every sign-in step threw, and the page crashed with React error 441 | `lib/auth/database-down.ts`: each step says that the database is not answering | not checked |
| 2026-12-28 | `test/security-ci` | admin sign-in | The proxy checked the session cookie with the raw `AUTH_SECRET`, the issuer with the trimmed one: a space around the value would have turned every admin request into a 404 | `lib/auth/session-cookie.ts` trims it the same way | yes |
| 2026-12-28 | `test/security-ci` | tests and CI | Review findings: a pull request passed Visual with nothing to compare; the migration guard missed `DECIMAL(10,2) NOT NULL`; the chaos run ignored every server error; `E2E_SUITE` could be emptied by `.env.local`; the mutation check ignored Ctrl-C; the secret guard flagged `=== undefined` with extra spaces | Visual fails without accepted pictures; brackets are emptied before the column check; only the outage stretch of the log is left out; one `SUITE` value; awaited child process; lookarounds take the spaces | yes |
| 2026-12-27 | `d35b901` | build | Vercel refused the lockfile (`ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`): it installs with pnpm 9, which does not read `overrides` from `pnpm-workspace.yaml` | The `mysql2` override is also in `package.json` `pnpm.overrides`; change both together | yes |
| 2026-12-27 | `3c1fa51` | auth-kit | `examples/hono-api` did not typecheck: `CryptoKey` is not a global type there (`better-auth-cookie.ts`) | The key's type is inferred from `crypto.subtle.importKey` | yes |
| 2026-12-27 | `b9a7b16` | e2e in WebKit | No page hydrated in WebKit and iPhone runs: WebKit applies the CSP's `upgrade-insecure-requests` to `http://localhost`, so scripts were asked for over https | The fixture (`e2e/test.ts`) drops that directive on a plain-http test origin; the site's header is unchanged | no |
| 2026-12-27 | `c062862` | e2e in WebKit | The smoke page check failed on two WebKit-only messages: a cancelled link prefetch, and the https Turnstile frame on the http test origin | `e2e/smoke.spec.ts` ignores those two messages | no |
| 2026-12-27 | `fix/worst-case-ui` | public empty states | With nothing published, public sections showed blank cards, headings over nothing, "0 projects shipped", or "No updates match those filters" with no filter set | `SectionEmpty` says what is missing and gives one next step; zero figures and useless filters are left out; the layout check in `e2e/layout.ts` fails on an empty list | not checked |
| 2026-12-27 | `fix/worst-case-ui` | admin pictures | A library file that did not load showed the browser's broken-image icon, or nothing | One `Thumb` (`components/admin/media/Thumb.tsx`) shows a tile that says so, in the library, picker, overview, post and project forms | not checked |
| 2026-12-27 | `fix/worst-case-ui` | e2e in CI | The `master` run failed when GitHub's API refused the runner (403, rate limit): the Knowledge sync logged errors and a cron answered an error | The test servers answer GitHub calls themselves (`scripts/e2e-offline.mjs`) | no |
| 2026-12-27 | `fix/worst-case-ui` | about | A long skill name left its card at 320px | The text side can shrink and break (`SkillGroupCard`); found by `e2e/worst-case.spec.ts` | not checked |
| 2026-12-27 | `fix/worst-case-ui` | settings | `runCronJobAction` checked the job name before the caller's permission; no job could run, but it broke the rule | The permission check comes first; `lib/admin/admin-gate.regression.test.ts` guards every action | not checked |
| 2026-12-27 | `fix/worst-case-ui` | public layout | The home page scrolled sideways at 320px, and long button labels, titles, topics and team names left their box | `ProjectCard` contains its hidden text; `.btn` wraps once it is as wide as its container; long words break | not checked |
| 2026-12-27 | `fix/worst-case-ui` | admin layout | A long name pushed Sign out off the header; the blog editor and the lead, media, skill and service pages were wider than a phone | Capped name with a title; `minmax(0,1fr)` columns; long words break | not checked |
| 2026-12-27 | `fix/worst-case-ui` | hydration | Version dates used the browser's locale, and initials cut an emoji in half, so server and browser text differed | `formatDateTime`; one `initialsOf` (`lib/initials.ts`) on whole graphemes, with a test | not checked |
| 2026-12-27 | `fix/worst-case-ui` | admin text | "1 inquiries", "skill(s)" and ungrouped tokens, costs and milliseconds | `countText` in `lib/admin/format.ts`; grouped numbers | not checked |
| 2026-12-27 | `fix/worst-case-ui` | photos | A photo that did not load showed a broken image | Initials or the project placeholder; a photo with an inline preview stays on it | not checked |
| 2026-12-27 | `fix/worst-case-ui` | sessions | The force logout list rendered every signed-in person | 20 people per page (`people` in `lib/sessions/query.ts`) | not checked |
| 2026-12-26 | 8acecfe | AI limits | Saving a provider's usage limit silently deleted every saved strict limit | `withLimit` keeps `limits.strict` (`lib/ai/admin/limits.ts`), with a test | not checked |
| 2026-12-26 | 259f3ff | settings | The maintenance end time was shown and saved as if the local time were UTC | Converted both ways in the Settings form | not checked |
| 2026-12-26 | d68bc6f | admin dialogs | Confirmations used the browser's own dialogs, which look foreign and cannot name the action | `ConfirmDialog.tsx`; no `window.confirm`, `alert` or `prompt` is left | no |
| 2026-12-26 | a5f4b76 | AI providers | Mistral was listed as free, but its Free mode no longer includes API use | Paid provider in `adapters.ts` and `policy.ts`; needs paid use allowed | no |
| 2026-12-25 | a05e0c7 | nav | With the mobile menu open, the faded header still took taps: the theme buttons did nothing or opened the search palette | The header is `inert` while the menu is open | not checked |
| 2026-12-25 | a05e0c7 | nav | The mobile menu stayed open after a link was followed, and after the window grew past 1023px, which left the page unusable | The menu belongs to the path it was opened on, and closes at the desktop width | not checked |
| 2026-12-25 | a05e0c7 | home | Only some rows of "Tools I work with" moved, the others wrapped, and play did not restart a row while its button had focus | Every row is one marquee with drag, back, pause and forward (`components/ui/marquee.tsx`) | not checked |
| 2026-12-25 | a05e0c7 | works | On the skill rows, a tap on a repeated chip did nothing, because the copies are inert | The marquee passes the tap to the first copy | not checked |
| 2026-12-25 | a05e0c7 | about | The skill grid was one column of 200px cards on phones | `SkillDrum`: three to six columns in a fixed-height cylinder; flat with reduced motion | not checked |
| 2026-12-26 | a05e0c7 | cache, db | `/about` failed with "`use cache` function took too long during prerendering": a database connection that never opened had no time limit, so the fill waited until Next stopped the render | One try of a database cache fill ends after 10 s and is retried (`retryUnavailable` in `lib/cache/cached.ts`); connecting ends after 10 s (`lib/db/prisma.ts`) | not checked |
| 2026-12-26 | 627b6b2 | home | A mouse press released just outside a tool row before it became a drag left the row stopped and ignoring later drags | The press ends on the window, not on the row (`components/ui/marquee.tsx`) | not checked |
| 2026-12-26 | 627b6b2 | admin | At 320px the two-factor button on `/admin/account` was wider than its card, and wider than the page with Linux fonts | Its label wraps | not checked |
| 2026-12-26 | 627b6b2 | theme | Brand colours saved with an opaque alpha part (`#rgbf`, `#rrggbbff`) skipped the contrast fix | `lib/skills/brand-color.ts` drops that part | not checked |
| 2026-12-26 | 627b6b2 | ci | The E2E workflow uploaded no report or traces: `.tmp-e2e` is a hidden folder, which `upload-artifact` skips | Hidden files on, with the paths named one by one (`.github/workflows/e2e.yml`) | not checked |
| 2026-12-26 | a05e0c7 | home | The tool rows stopped under the cursor and ignored a sideways trackpad swipe | Only a held row stops; a sideways wheel moves it (`components/ui/marquee.tsx`) | not checked |
| 2026-12-26 | a05e0c7 | admin, sign-in, chat | A second focus ring around all six code cells and around the chat field: plain `outline-none` loses to the site-wide `:focus-visible` rule | `focus-visible:outline-none` on fields that show focus another way | not checked |
| 2026-12-26 | a05e0c7 | admin | A sheet inside a `space-y-*` parent opened at the top on phones and 16 px low on desktop | Forced top margin in `components/admin/ui/Sheet.tsx` | not checked |
| 2026-12-26 | a05e0c7 | about | With reduced motion, the lower icons of a long skill picker were cut off and could not be reached | The still column scrolls (`components/ui/marquee.tsx`) | not checked |
| 2026-12-25 | a05e0c7 | theme | 23 brand colours of skill icons had a contrast under 2:1 in one theme | `lib/skills/brand-color.ts` mixes them to 3:1 | not checked |
| 2026-12-25 | a05e0c7 | home | The hero callouts overlapped on narrow phones | Labels keep a distance of 24px | not checked |
| 2026-12-25 | a05e0c7 | consent | The open cookie banner covered the footer Legal links | Focused controls scroll clear of the banner, and widths under 1024px get 7rem of room below the page while it is open | not checked |
| 2026-12-25 | uncommitted | strict limits | The confirm dialog sat inside the limits form, so one form was nested in another. Found in the AI pages redesign | The dialog is outside the form (`components/admin/ai/StrictLimits.tsx`) | not checked |
| 2026-12-25 | uncommitted | provider page | The price and limit tables made the page wider than a phone, and their hidden labels widened it more | Columns fold on phones and the table wrappers are `relative` | not checked |
| 2026-12-25 | uncommitted | admin skeletons | Every admin skeleton sat 32 px lower than its page, so the content jumped up on load: the hidden "Loading" text came first and took the spacing | The text is last in `SkeletonPage` | not checked |
| 2026-12-25 | uncommitted | admin top bar | At 1024 px on a touch screen every admin page was 10 px wider than the screen | The search box may shrink (`Topbar.tsx`) | not checked |
| 2026-12-25 | uncommitted | provider switches | After a save the switch showed its old state as final until the page had refreshed | It stays busy until the refresh ends (`useTransition`) | no |
| 2026-12-25 | uncommitted | chatbot settings | A section and a field had the same id, `tone`. Found by the accessibility test | The section id is `replies` | yes |
| 2026-12-25 | uncommitted | test runner | Specs attached to `--serve` signed chat cookies with another secret, so the rating test failed | `INTERNAL_SIGNING_SECRET` is in `serve.env` (`scripts/e2e-local.mjs`) | not checked |
| 2026-12-25 | uncommitted | conversations | The list dimmed at every 30-second refresh, and a filter change showed an empty table for a moment | It dims only while a new filter loads (`isPlaceholderData`) | not checked |
| 2026-12-25 | this commit | build | Vercel builds took 3 to 5 minutes: every photo was resized again (27 s) and the type check took 100 s on two cores | Photos are on Cloudinary, so the build makes none; preview builds leave the type check to CI; builds skip test files | no |
| 2026-12-25 | this commit | build log | Preview builds logged about 200 errors, "DATABASE_URL is not set", although defaults were used on purpose. A Node warning came from the open range `>=24.0.0` | No error is logged when a build has no database; `engines.node` is `24.x` | no |
| 2026-12-25 | this commit | works page | Structured data put the site address in front of a photo that already had a full address | The photo address is resolved against the site address | not checked |
| 2026-12-25 | this commit | deploy | Vercel refused the whole build: `/api/cron/catch-up` asked for 300 seconds and this project's plan accepts 60 | One call runs at most 60 seconds and answers `more` while late jobs are left; GitHub Actions and Docker call again. A unit test fails when any route asks for more than 60 | yes |
| 2026-12-25 | this commit | package check | `verify:packages` failed in CI after the move to pnpm 12, which no longer reads `pnpm.overrides` from `package.json` | The overrides are in the fixture's own `pnpm-workspace.yaml` | not checked |
| 2026-12-25 | this commit | webhooks and AI addresses | The address was checked, then looked up again to connect, so a name could answer differently the second time. Found in the resource audit | `lib/monitoring/pinned-fetch.ts` connects to the checked address. One block list serves monitors, webhooks and AI addresses | not checked |
| 2026-12-25 | this commit | release | The workflows used pnpm 9 and actions by tag, which can be moved. Found in the resource audit | pnpm 12 as used locally, actions pinned to commits | not checked |
| 2026-12-25 | this commit | AI cost | AI work went on after the admin had left the page. Found in the resource audit | Nine routes stop (`supportsCancellation`), and `keepRunning` holds the function until usage is recorded | not checked |
| 2026-12-25 | this commit | browser download | Every page shipped the animation library for its icons, and the footer fetched pages nobody asked for. Found in the resource audit | Icons are plain drawings until first used; footer links do not prefetch | not checked |
| 2026-12-25 | this commit | page views | Anyone could send page views without a limit. Each one costs Redis commands, so a script could use up the free allowance. Found in the resource audit | Limits in memory come first: 2,000 views a day for each instance, 30 a minute for each address. Refused views get the same answer | not checked |
| 2026-12-25 | this commit | cache | A cache purge that Redis refused was reported as done, so old pages could stay for a day. Found in the resource audit | The purge writes to Redis directly, tries again after 5 s and 30 s, rebuilds the pages, and tells the admin | not checked |
| 2026-12-25 | this commit | daily jobs | `blog-publish`, `session-cleanup`, `audit-prune` and `sign-in-links` answered 200 after an error, so QStash did not try again. Found in the resource audit | They answer 500 | not checked |
| 2026-12-25 | this commit | media-kit | When Cloudinary was down, a file looked missing. Found in the resource audit | Only a 404 means missing. Other failures raise `StorageError`, and an upload says that the media store did not answer | not checked |
| 2026-12-25 | this commit | admin and API cost | The media library loaded full originals, API client pages called GitHub and npm live, content API answers lived 60 s, the maintenance setting was read every 5 s, and each monitor check opened a transaction with nothing to change. Found in the resource audit | Small image copies, the cached snapshots, one hour with purges, 30 s, and a transaction only when a state changes | not checked |
| 2026-12-25 | this commit | browser download | The blog editor shipped Node's crypto, the feedback and privacy forms shipped zod, and public pages shipped the static project list. Found in the resource audit | The values that the browser needs moved to small modules with no server imports | not checked |
| 2026-12-25 | this commit | cache | Next keeps "use cache" entries in each instance's memory and purges them only on the instance that saved. Another warm instance could rebuild a page from its old copy. Found by reading the docs, not seen live | `cacheMaxMemorySize: 0`, so every fill goes through Redis, which all instances check for purges | not checked |
| 2026-12-25 | this commit | hosting cost | Vercel paused the project for Active CPU (4 h 18 min of 4 h). Every page and share image rebuilt every five minutes, because all of them read the active domain with a five-minute life | Pages live a day and rebuild when content or the active domain changes, `/about` and `/cv` one hour; monitors run every 15 minutes and publish due posts; emailed and copied links read the domain live | not checked |
| 2026-12-24 | 765316c | e2e blog specs | CI failed: the Post sources stub missed `?private=1`, so the real list loaded; a text tool test typed before the editor knew the caret had moved; the history restore test could pass its 30 s limit | The stub matches the query; the test waits two frames after each arrow key; the restore test is marked slow | yes |
| 2026-12-24 | 1a8b7cc | blog editor | The "Saved" label could differ between the server and the browser, which logged a hydration error (React #418) | The label's text may differ on hydration, as in the revision list | yes |
| 2026-12-24 | 3bf57cd | chat conversations | Anyone who knew a conversation id could read its history through the chatbot or add to it; callers with no cookie were new each time and could use up the daily limit | A signed cookie names the conversations a browser started; a daily cap for each visitor or address, one shared cap for unknown callers | yes |
| 2026-12-24 | 915f510 | chat-kit, ai-core | Owner guidance could be repeated to visitors, and a streamed request could be sent again without a reservation | Copied runs of private text are refused; one reservation covers one streamed request | yes |
| 2026-12-24 | f1484d6 | draft answers | A stand-in refusal could be stored as a draft; names stayed in questions; the oldest replies were read first | Refused text is not stored; capitalised words that are not public are removed; the newest 2,000 come first | yes |
| 2026-12-24 | 378e150 | Voyage search | One text that Voyage refused stopped every later part from being prepared | The part is skipped; the run stops only after 10 refusals with nothing saved | yes |
| 2026-12-24 | 031384d | restore, training | A restore could bring back an old privacy approval; a Training entry could hold private details | The approval and both switches are kept as they are; such entries are refused | yes |
| 2026-12-24 | 1b45abf | blog text tools | After a suggestion arrived, keyboard focus could be lost: it was moved in an animation frame that may run before React draws the panel | Focus moves in an effect, after the panel is on the page | yes |
| 2026-12-24 | 1b45abf | e2e blog specs | The blog AI specs could never pass on a fresh server: the switch was off, two specs still expected one-click writing for a Medium post, and a drag test scrolled while dragging | `scripts/e2e-local.mjs` sets `ENABLE_BLOG_AI`; the specs choose Short; both rows are on screen before the drag | yes |
| 2026-12-24 | 24aa4d3 | blog writing steps | A version saved by someone else could be overwritten with older fields, and "Keep my version" could drop typed rows | A newer version loads whole or asks first; typed rows are what is kept | yes |
| 2026-12-24 | 5f0aea6 | blog trash, audit | A post restored from the trash lost its Outline and sections; audit rows kept headings written from private sources, and the full text of deleted posts | The trash snapshot holds the writing session; audit rows hold the number of sections, and `auditView` of the post | yes |
| 2026-12-24 | 4fec5f6 | blog AI tools | Text of a post written from a private source could go to Providers that may train on prompts; unreadable stored sources counted as none | `aiForPost` keeps only no-training Providers; an unreadable source counts as private | yes |
| 2026-12-24 | fdc55fd | blog-kit build | `findLast` is ES2023, but the packages build for ES2022, so `verify:packages` failed | `slice().reverse().find()` in `sections.ts` | yes |
| 2026-12-24 | e79da9c | feedback | With an approved rating, `/feedback` nested a paragraph in a paragraph, so React rebuilt the page on load; the star label also had no role | `Rating` is a `span` with `role="img"`; the feedback spec opens the page with a rating published | not checked |
| 2026-12-24 | e79da9c | e2e database | Two connections could mix their statements in the PGlite helper and fail with `08P01` | `scripts/e2e-pglite.mjs` treats an unfinished statement as a transaction | not checked |
| 2026-12-24 | e79da9c | e2e chatbot | The chatbot specs skipped themselves because no Provider was set, and the check for its code on `/contact` hung once it ran | `scripts/e2e-chat-model.mjs` answers as a stand-in Provider; that check blocks Turnstile | not checked |
| 2026-12-24 | da07583 | e2e blog AI | After release 2 was merged into release 3, ten blog specs found no AI tools: the stand-in settings limited blog to Groq, which has no key | `scripts/e2e-local.mjs` limits blog to Mistral, the fixtures' saved (fake) credential | yes |
| 2026-12-24 | da07583 | e2e strict limits | The refusal check matched the unlock toast as well as the form's own message | The check looks only inside the Strict limits region | yes |
| 2026-12-24 | fb6ba93 | e2e text tools, Outline | The E2E run on `master` after PR 184 failed: a second tab was used while its page still streamed (two matching fields), and a typed letter landed after the selected text | The second tab waits for its page and fields are found by role; the caret position is checked before typing | yes |
| 2026-12-25 | 0492647 | dependencies | Published security warnings for installed `sanitize-html` (script bypass, recursion), `domutils`, `nodemailer` (address parsing), `undici` and `ws` | Updated inside the existing ranges; only the lockfile changed. Left alone because the site does not use the affected part: `mysql2` (Postgres only), `better-auth` (phone number plugin off), `es-toolkit` (`template`, reached only through charts), and `semver`, `postcss-selector-parser`, `esbuild` (no visitor input). `hono` is in the example app only | no |
| 2026-12-25 | dd25a39 | API clients | Checkboxes were 16 px, under the 24 px minimum; the touch target check failed in CI once a new training button sat close to one, which depends on how many repositories GitHub returns | Every checkbox and radio in `ApiClientForms.tsx` is 24 px | yes |
| 2026-12-23 | 28cd1a5 | e2e AI chains | The stale-save test hung on CI at `response.finished()` for the refresh; the cause of the hang on CI is not confirmed (the page recovers locally, also at 6x CPU slowdown) | The wait is removed; the retry loop waits for the refresh and still fails when an edit is dropped | yes |
| 2026-12-23 | 9e68d63 | e2e AI specs | `flipBlogSwitch` reloaded before the save had answered, so on CI the save was cancelled and `ai-chains` failed | The helper waits for the saved message; the second tab in `ai-chains` waits for hydration | yes |
| 2026-12-23 | f16b2e0 | admin AI activity | The trend charts pushed the page 4 px past a 375 px screen in CI (Linux fonts); it fitted on macOS | The chart grid has `grid-cols-1`, so its tables scroll inside their cards; `e2e/a11y.spec.ts` covers it | yes |
| 2026-12-22 | 7a258a2 | cron tests | `lib/cron/monitors-route.test.ts` failed in CI: its route loads the auth kit, which needs `AUTH_SECRET`, and CI sets none. Local runs set it, which hid the failure | The test sets its own value before it loads the route | yes |
| 2026-12-22 | 2e20604 | admin AI chains | A chain save refused as out of date (another AI setting was saved meanwhile) refreshed the page and dropped the unsaved edits | The editor starts again only when the saved chains change; `e2e/ai-chains.spec.ts` covers it | not checked |
| 2026-12-22 | e630dd7 | AI runtime | The free-only fallback, used when the saved AI setup cannot be read, could run a paid OpenRouter model | The fallback also turns `OPENROUTER_ALLOW_PAID_MODELS` off (`lib/ai/runtime-core.ts`) | not checked |
| 2026-12-22 | `feat/ai-core-1` | admin sign-in, reset, unlock | Turnstile wider than the card on phones, empty gap above the button, side gutters lost to the safe-area rule, `ease-[var(--ease-out)]` dropped as ambiguous | Quiet Turnstile, compact size, `:where(.admin-root)`, `ease-out-strong` | `lib/admin/unlock-form.test.ts` (widget only) |
| 2026-12-22 | `feat/ai-core-1` | mobile, site and admin | Hover styles stuck after a tap, gray tap flash, iOS zoom into fields under 16 px, no press feedback on link cards, status bar dark on the light site, pull-to-refresh could drop a half-filled admin form | See "Mobile feel" in `HANDOVER.md` | not checked |
| 2026-12-22 | d3ae902 | phone menu, e2e | On phones up to about 430 px wide the menu's close button ran past the right edge (5 px at 390). The e2e job was red on `master` too: this, a footer test for the old markup, Turnstile's own console noise, and a contrast check taken mid-fade | `--drawer-w` minimum 216px; tests updated for the new footer, Turnstile's origin and scroll-driven reveals | not checked |
| 2026-12-22 | 2d31e67 | ai-core guard, blog-kit | A key written with JSON escapes, or a wrapped or encrypted private key, passed the leak filter; `sk-your-key-here` in a post was refused | blog-kit also checks the decoded fields; the guard accepts PEM headers and line wraps, and lets obvious placeholders through | not checked |
| 2026-12-22 | e421667 | ai-core guard | `looksLikeLeak` missed current key formats (Anthropic, OpenAI project, GitHub fine-grained, npm, Groq, Resend), so a chat reply or generated post holding one would not be refused. No real leak found | Prefix list per provider in `packages/ai-core/src/guard.ts`, with `guard.test.ts`; placeholders in posts still pass | not checked |
| 2026-12-22 | uncommitted | about, works | axe color-contrast: small labels at `opacity-60` were 4.41:1 (needs 4.5:1) | `opacity-70` on the GitHub, npm and contributions sections of About and on the works page facts | no |
| 2026-12-22 | this commit | admin sheets | Users, Manage, "View sessions" opened a sessions page that ignored every click until a refresh: `cacheComponents` keeps the users page mounted but hidden, and its `<dialog>` stayed modal, so the browser kept the visible page inert | `Sheet` closes its dialog in the effect cleanup, which runs when the page is hidden; covers every `Sheet` | no |
| 2026-12-21 | this commit | feedback | With 1 or 2 entries the grids left a lone card in a 3-column row; home hid the section below 3 Featured | `FeedbackGrid` fills the row with a write invite below 3; no minimum | no |
| 2026-12-21 | this commit | works, about, home | axe color-contrast: accent text on `bg-bICON_FADE` chips (works platform filter, about service tabs) was 4.33:1; teams marquee at `opacity-60` was 4.41:1 | `--b-icon` light value `#b8260f` to `#ad230e` (4.76:1 on the fade, 5.65:1 on the page); marquee `opacity-75` | no |
| 2026-12-21 | 0047d14 | home, feedback | Home feedback section returned null below 3 Featured, so the path to write feedback was hidden; `/feedback` had no internal links beyond its own `#share` anchor | Section shows a write invite when empty and also renders on works and about; `/feedback` links to works, about and ends with `FinalCta` | no |
| session (date not in git) | not in git log | admin/monitoring | "New product" form opened inline, leaving a gap in the layout | Moved to a side Sheet | not checked |
| session (date not in git) | not in git log | e2e/api-clients | Touch-target check failed: 16px checkboxes on /admin/api-clients | Raised to 24px | not checked |
| 2026-12-20 | 6563521 | home hero | labels 3 and 4 drifted over the headline on tablets after d4a7ce9 | reset the inline top offset once on resize | no |
| 2026-12-20 | fef84bb | home hero | bottom plate of the 3D stack clipped on phones | budget floor room below the stack, not only headroom above | no |
| 2026-12-20 | 3da3e3f | home | main hero button sat below the fold at 320x568 and on phones held sideways | compact hero on short portrait phones; side-by-side hero on landscape phones | no |
| 2026-12-20 | 214fd9a | home, about | body copy ran over the live backdrop; about stats bled to the screen edges | filled card surfaces restored; stats placed in the page container | no |
| 2026-12-19 | b575875 | e2e/admin | Drawer swipe test measured mid-animation | Wait for the drawer to settle before the flick | not checked |
| 2026-12-19 | b575875 | e2e/works | Works links duplicated by the sidebar submenu | Scoped the links to main content | not checked |
| 2026-12-20 | uncommitted (branch fix/legal-review) | legal/cookies | Cookie policy named the chat cookie `chat_vid`; real name is `sahan_chat_vid` (`app/api/chat/route.ts`) | Corrected the name in the cookie inventory | not checked |
| 2026-12-20 | uncommitted (branch fix/legal-review) | legal/consent | Consent cookie POSTs could overlap, so an older grant overrode a newer denial | Serialized the writes | not checked |

## Generated from git: fix commits (last 200 commits, subject starts with fix( or fix:)

"What broke" is not in the subject. Read the commit body for detail. Regenerate with `git log -n 200 --format=%h|%ad|%s --date=short` and filter for `|fix`.

| Date | Hash | Area | What broke | Fix (from subject) | AI hallucination? |

| --- | --- | --- | --- | --- | --- |

| 2026-12-19 | b575875 | e2e | (see commit) | settle drawer before flick, scope works links to main, 24px feed toggles | not checked |
| 2026-12-19 | c160262 | monitoring | (see commit) | CSP region guard and CodeRabbit findings; allow bot re-dispatch in PR review | not checked |
| 2026-12-19 | ed8fb0f | monitoring | (see commit) | apply review findings and e2e fixes | not checked |
| 2026-12-19 | dfe2ae8 | - | (see commit) | apply review findings on the token reminder, API client order, slugs and alerts | not checked |
| 2026-12-19 | 97ec0a0 | api-clients | (see commit) | Configure pages refresh after a site save; expiry-day mail still goes after the hour | not checked |
| 2026-12-19 | b5dba3b | api-clients | (see commit) | review follow-ups before the pull request | not checked |
| 2026-12-19 | 958afee | unlock | (see commit) | a HEAD request keeps the refusal message; a successful unlock clears it | not checked |
| 2026-12-19 | 69fe60e | api-clients | (see commit) | Configure page renders when GitHub cannot be reached; e2e for rotation overlap | not checked |
| 2026-12-19 | 2a852f7 | admin | (see commit) | a refused unlock attempt shows its error once | not checked |
| 2026-12-19 | 8e5c59a | release | (see commit) | publish with the npm that Node 24 ships | not checked |
| 2026-12-19 | 52c17cc | admin | (see commit) | unlock gate accepts a person check from every site domain; Show button on the secret field | not checked |
| 2026-12-19 | 01182aa | monitoring | (see commit) | alert emails share an 8 s deadline, four at a time | not checked |
| 2026-12-19 | 5c2f1a3 | - | (see commit) | code review tickets #92-#98 | not checked |
| 2026-12-19 | 8a76abe | security | (see commit) | feed limit answers 429 only; pinned check decodes compressed bodies and keeps the timeout error | not checked |
| 2026-12-19 | de42313 | security | (see commit) | review fixes for token purpose, rate limits, cron secret, monitor checks, password length | not checked |
| 2026-12-18 | 1d67124 | ci | (see commit) | pack packages with a flag pnpm 9 accepts | not checked |
| 2026-12-18 | ad72b2c | about | (see commit) | cache GitHub stats so the page survives revalidation | not checked |
| 2026-12-18 | 3355524 | admin | (see commit) | a collapsed editor card keeps padding under its title | not checked |
| 2026-12-18 | 1415407 | admin | (see commit) | four stat tiles across from 1280px; top bar right side never squeezed | not checked |
| 2026-12-18 | 5d33c7f | admin | (see commit) | design review fixes; unlock page fails open on a Cloudflare outage | not checked |
| 2026-12-17 | 859c6c7 | admin | (see commit) | motion audit fixes and top bar title on streamed pages | not checked |
| 2026-12-16 | 7ff6552 | api | (see commit) | client cap in a serializable tx; feed limits fail closed | not checked |
| 2026-12-16 | 65604fc | e2e | (see commit) | delete a lead from its page; treat cookies() inside after() as signed out | not checked |
| 2026-12-16 | f1491e4 | chat | (see commit) | closed chat wrapper no longer blocks taps on mobile | not checked |
| 2026-12-15 | 87f387a | sync | (see commit) | give the project sync a 120 s transaction timeout | not checked |
| 2026-12-14 | 12ffcdf | a11y | (see commit) | date-field focus ring, Turnstile tab stop, settled admin reveals | not checked |
| 2026-12-14 | f3c407c | a11y | (see commit) | light-theme contrast, inert marquee copies and cv links | not checked |
| 2026-12-14 | 20e91ad | site | (see commit) | render the works list on the server | not checked |
| 2026-12-14 | d15bae5 | admin | (see commit) | mobile-first breakpoints and positioned table scrollers | not checked |
| 2026-12-14 | ad1c3ad | admin | (see commit) | media detail crash, page headings, slug label and expired-link exits | not checked |
| 2026-12-14 | 0b8c745 | account | (see commit) | keep the toast when a passkey or authenticator app is removed | not checked |
| 2026-12-14 | b8f6283 | a11y | (see commit) | contrast, names, ids, headings and hints | not checked |
| 2026-12-14 | 29e47b8 | passkeys | (see commit) | allow the localhost relying party on a localhost build | not checked |
| 2026-12-14 | be82742 | audio | (see commit) | draw the wave without a per-frame React state update | not checked |
| 2026-12-14 | 483f99d | site | (see commit) | load Vercel analytics only on Vercel | not checked |
| 2026-12-14 | 2d15692 | works | (see commit) | build with an empty projects table; no nested forms | not checked |
| 2026-12-14 | 4d7bccf | cron | (see commit) | maintenance reads the content_blocks table | not checked |
| 2026-12-14 | c47e48c | leads | (see commit) | a status change refreshes the list and the detail | not checked |
| 2026-12-14 | e8ce38f | chatbot | (see commit) | the training edit form shows the saved entry | not checked |
| 2026-12-14 | f7de031 | rbac | (see commit) | diff and validate custom roles; hide training from SUPER_ADMIN | not checked |
| 2026-12-14 | 8979e81 | users | (see commit) | manage sheet keeps focus and shows the saved role | not checked |
| 2026-12-14 | b693241 | admin | (see commit) | keep result toasts when a form removes its own row | not checked |
| 2026-12-14 | 528b332 | admin | (see commit) | read the sidebar cookie name from a server-safe module | not checked |
| 2026-12-14 | 345a8b5 | admin | (see commit) | start request APIs before the first await | not checked |
| 2026-12-14 | 406873d | db | (see commit) | reach a local Postgres through the Neon WebSocket proxy | not checked |
| 2026-12-13 | 9636a7b | cron | (see commit) | QStash sync targets the first live site host, not a dead domain | not checked |
| 2026-12-13 | 7169157 | about | (see commit) | stop runner sprite preload leaking into /about prefetches | not checked |
| 2026-11-04 | 6b07b85 | cache | (see commit) | retry hard only while building | not checked |
| 2026-11-04 | 5928d8b | cache | (see commit) | read the dropped-socket error Neon reports, back off longer | not checked |
| 2026-11-04 | 49ade2b | cache | (see commit) | retry cache fills when the database drops the connection | not checked |
| 2026-11-04 | 083d071 | site-url | (see commit) | probe the active origin inside a cache scope | not checked |
| 2026-11-04 | cf7643d | build | (see commit) | use the first site origin while prerendering | not checked |
| 2026-11-04 | b9060bb | build | (see commit) | retry the build migration when the database is unreachable | not checked |
| 2026-10-22 | df1f6b5 | propertyfinder-kit | (see commit) | review fixes | not checked |
| 2026-10-22 | 8d72150 | chat-kit | (see commit) | review fixes for business sites and query matching | not checked |
| 2026-10-21 | 279cf20 | db | (see commit) | only migrate databases whose DATABASE_URL is set | not checked |
| 2026-10-16 | 28ab650 | email | (see commit) | enforce webhook body size limit while streaming | not checked |
| 2026-12-20 | 29c7069 | works | next page frozen and scroll-locked after a link inside the work detail sheet | the sheet closes before its in-app links navigate | no |
| 2026-12-21 | 0e726ea | public pages | Sticky elements (post contents rail, home FAQ aside) scrolled away: `overflow-x-hidden` on `<main>` and `overflow-hidden` on page wrappers made scroll containers. | Both now use `overflow: clip`, which clips without a scroll container. The updates filter panel lost `sticky`: with all tags open it is taller than the screen. | yes |
| 2026-12-22 | 3983e22 | e2e | E2E on master failed at the route coverage step: `/humans.txt` had no spec | `e2e/seo.spec.ts` requests it | no |
| 2026-12-22 | 3983e22 | seo | Long blog titles were cut mid-phrase; articles credited "Sahan" without the Person `@id` | `documentTitle` drops the name or shortens at a colon; `authorName` maps to the full name | no |
| 2026-12-22 | 3983e22 | updates | public post showed "(Add an image here ...)" editor prompts left by failed AI images | `dropImagePrompts` in the public post loader | no |
| 2026-12-22 | uncommitted | cv | Dates and labels on `/cv` were 4.41:1 in the light theme; hidden because CI stopped before the a11y spec | `opacity-60` raised to 70 | no |
| 2026-12-26 | 4f24f50 | ai | With the AI window locked, changing Paid use or Prompt training did nothing and left the control disabled: the MFA dialog was never rendered | `use-policy-change.ts` with `step.dialog` rendered by each caller | not checked |
| 2026-12-26 | 12312a7 | ai | `OPENROUTER_ALLOW_PAID_MODELS=true` let a paid model run although a developer had saved "Not allowed" | The saved answer wins; the variable is the default only | not checked |
| 2026-12-26 | e48402d | audit | `audit()` in a transaction read the actor's role on a second connection: an accepted invitation was logged with no role, and a pool of one waited until the 15 s timeout | The role is read through the same transaction | not checked |
| 2026-12-27 | uncommitted | security | `/admin/x.png`, `/api/admin/y.js` and `/preview/z.svg` did not reach the proxy: no IP list, unlock gate or CSP on them | `proxy.ts` matcher lists `/admin`, `/api` and `/preview` whatever the path ends in | no |
| 2026-12-27 | uncommitted | security | A made-up session cookie passed the proxy: `/admin` answered 200 with the panel shell, without the unlock cookie | auth-kit `createSessionCookieCheck` verifies the signature when given `secret` | no |
| 2026-12-27 | uncommitted | email | `attemptHint("constructor")` returned a function instead of null | `Object.hasOwn` before the lookup | no |
| 2026-12-27 | uncommitted | forms | The hourly limit shared by every visitor was counted before the token and Turnstile checks: 100 junk posts closed the contact form for an hour | The shared limit is counted after every check, in `lib/inquiries/submit.ts`, `/api/feedback` and `/api/privacy-request` | no |
| 2026-12-27 | uncommitted | monitoring | The uptime check's address guard let IPv4-compatible, 6to4, Teredo and local NAT64 addresses through | Four ranges added to `lib/monitoring/ssrf.ts` | no |
| 2026-12-28 | uncommitted | deploy | Vercel Hobby ISR write limit reached: 189 deployments in 16 days, each refilling about 3,000 write units | `scripts/vercel-ignore.sh` skips preview builds and production builds with no site change | no |
| 2026-12-28 | uncommitted | monitoring | With several approved addresses, 3 s per connect attempt used up the caller's 5 or 10 s deadline before the later addresses were tried | `connectAttemptMs` shares 4 s between the addresses, in `lib/monitoring/pinned-fetch.ts` | no |
| 2026-12-28 | uncommitted | cache | `/about` built from the last good GitHub copy kept it six hours, and "Refresh" in `/admin/api-clients` reported success without a new answer | A last good copy gets the five-minute life (`isLastGoodCopy`), and "Refresh" reads both sources and says which did not answer | no |
| 2026-12-28 | uncommitted | deploy | The Vercel build gate cancelled a redeploy of the live commit, so a changed env var or secret would not take effect | `scripts/vercel-ignore.sh` builds when the previous SHA is HEAD | no |

## Template for new entries

| Date | Hash | Area | What broke | Fix | AI hallucination? |

| --- | --- | --- | --- | --- | --- |

| YYYY-MM-DD | <sha or uncommitted> | <scope> | <symptom, one line> | <what changed, one line> | yes / no / not checked |


# Audit trail: merged PRs and recent commits on master.

Last updated: 2026-12-31

Source of truth: git. This table is a snapshot generated from `git log`. Regenerate with:

```
git log --merges --first-parent master -n 40 --format='%h|%ad|%s' --date=short
git log --no-merges -n 60 --format='%h|%ad|%s' --date=short
```

Summary = PR branch name (text after the last `/`), not a reviewed description. Read the PR for detail.

Portfolio 4.3.0 (review fixes, e2e noise, AI and Media pages) is on master (PR 214).

On `feat/standby-database`, not merged: Portfolio 4.6.0 (standby database, alerts for limits and outages, quieter monitors). No migration.

On master: Portfolio 4.5.1 (sign-in answers when the database is down).

On master: Portfolio 4.5.0 (Feedback invites: single-use links, one additive migration), from `feat/feedback-invites`.

Not on master yet: Portfolio 4.4.0 (CMS pages for Feedback, CV, Privacy request and Site-wide, show or hide switches) on `feat/cms-coverage`.

Not on master yet: Portfolio 4.3.2 (security probes, `security.yml` with a secret scan, sharded e2e jobs, `visual.yml`, `deep.yml`, contract, fuzz, chaos and mutation tests, proxy matcher and signed session cookie fixes) on `test/security-ci`. Portfolio 4.3.1 (worst-case UI fixes, the `break-ui` datasets, and the worst-case, smoke, performance and coverage checks in CI) on `fix/worst-case-ui`; group 3 of the resource audit (portfolio 2.3.3) on `fix/audit-group-3`, and portfolio 2.4.0 (scheduler and Neon fallbacks, photos on Cloudinary, npm 1.0.0) on `feat/resilience-and-images`, which contains it.

Portfolio 4.0.0 is on master (PR 196): Settings redesign, new email layout, sign-in link in the new-device alert, in-app confirm dialogs, Mistral as a paid provider, default limits under each provider's free allowance, paid use and prompt training set from Providers and Chains.

Portfolio 4.1.0 is on master (PR 211, spec #198). Media accounts saved in the panel with sealed credentials and a connection test, Environment accounts as the fallback, upload chains, caps and measured figures, a Media overview, library filters, "Sync site files" and video. One migration that only adds things, `20261226120000_media_accounts`. Commits so far: 2411afe (accounts and registry), 7902f8e (library), 16ddb7f (chains), 5463e22 (account actions and test), 9a03487 (figures and caps), 9985610 (overview).

Not on master: portfolio 4.2.0 on `feat/media-move` (spec #199, tickets #207 to #210). Files move between Media accounts: chosen files or a whole account, in the background, with pause, retry and undo. One migration that only adds two tables, `20261227120000_media_moves`.

## Merged PRs (first-parent master, last 40 merges)

| Date | Merge hash | PR | Summary (branch) |
| --- | --- | --- | --- |
| 2026-12-25 | bdead36 | 186 | perf/neon-schedules |
| 2026-12-25 | 81f544f | 185 | feat/chat-kit-2 |
| 2026-12-24 | 25eb8f3 | 184 | feat/blog-kit-2 |
| 2026-12-23 | 372e169 | 183 | feat/ai-core-1 |
| 2026-12-22 | `feat/ai-core-1` | fix(auth): Turnstile only shows when a tap is needed and fits phone cards; sign-in gutters; named easing class |
| 2026-12-22 | `feat/ai-core-1` | fix(mobile): hover only on real pointers, press feedback, 16 px fields on touch, safe areas, status bar colour per theme, keyboard-aware chat |
| 2026-12-22 | e421667 | fix(ai-core): secret filter knows current key formats; portfolio version 2.0.0 and its rule in AGENTS.md; glossaries for ai-core, chat-kit and blog-kit |
| 2026-12-22 | (uncommitted) | feat(seo): client websites titled "<Project> website developer" with the builder in the first paragraph; legal name, degree and profile links corrected; contrast of small labels on About and works |
| 2026-12-21 | (uncommitted) | feat(seo): visible aliases in footer, LinkedIn and npm links, home title with Sahan Sac, Tangalle in description and location, dead .com dropped from sameAs, two more developer pages |
| 2026-12-21 | 0047d14 | feat(site): feedback section on home, works and about with a write invite when none are Featured; feedback page links to works, about and the closing contact section |
| 2026-12-21 | bb0369f | feat(site): portrait viewer (`components/site/PortraitViewer.tsx`): native dialog, two-sided CSS 3D card, opened by the hero and nav portraits; `sahan-mark.webp` recut at 192 px and used in the nav |
| 2026-12-21 | c4864e6 | feat(home): larger hero portrait at every size; headline cap 4.5rem to hold the main button above the fold |
| 2026-12-21 | 0e726ea | fix(site): page wrappers clip instead of hide overflow, so sticky rails stay in view |
| 2026-12-21 | 76541dd | feat(updates): post page reading progress, active section in contents, author mark, related grid; one focus ring on cards |
| 2026-12-21 | 68bb4f8 | fix(blog): excerpts keep word breaks between blocks and cut at a word boundary on every source |
| 2026-12-21 | ed69dc3 | feat(updates): whole-card links, capped tag filter, side contents rail and related cards on posts |
| 2026-12-21 | 0311504 | feat(site): audio switch as one neutral pill, accent only while playing |
| 2026-12-21 | 62f936a | fix(site): card links answer a press while hovered |
| 2026-12-21 | 51cb48d | feat(site): filled card surfaces for works, experience, GitHub and npm; footer contact list with phone and location |
| 2026-12-21 | 3d63c83 | feat(site): footer with email row, copy action, back to top and wider link targets |
| 2026-12-20 | 91b82bd | feat(works): per-work switch for the live preview, on the work page and in monitoring (migration `20261220120000_project_live_preview`) |
| 2026-12-20 | 29c7069 | fix(works): close the detail sheet before its links navigate |
| 2026-12-20 | 07d0ee1 | feat(admin): portrait on the unlock page, with img-src 'self' in its policy |
| 2026-12-20 | add96ce | feat(home): services follow the work, feedback moves before the questions |
| 2026-12-20 | aa2f55a | feat(site): footer in the new shell, in page flow, with labelled links |
| 2026-12-20 | 3da3e3f | fix(home): hero action above the fold on short phones and in landscape |
| 2026-12-20 | 5f7b7a7 | feat(admin): portrait as the brand mark in the sidebar, mobile nav and sign-in |
| 2026-12-20 | c1a0f5a | feat(works): View work action in the project detail sheet |
| 2026-12-20 | 8f83855 | feat(site): clearer theme switch and nav action hover |
| 2026-12-20 | 214fd9a | fix(site): restore filled surfaces under body copy |
| 2026-12-20 | 3dcad55 | feat(home): portrait and name lead the hero, and dock in the nav |
| 2026-12-20 | 98057d2 | feat(site): room light behind the backdrop, wider quiet zone |
| 2026-12-20 | 2f9f534 | feat(site): updated full-length portrait |
| 2026-12-20 | 83bea2e | fix(seo): flattened portrait for the Person image |
| 2026-12-20 | 70b0b42 | perf(site): backdrop at 20 fps with a sharper pixel budget |
| 2026-12-20 | 6563521 | fix(home): restore hero label positions |
| 2026-12-20 | 86abfa1 | feat(site): wiring-sheet backdrop on every public page |
| 2026-12-20 | d4a7ce9 | perf(home): size hero leader lines by transform, not width |
| 2026-12-20 | 6de13d8 | feat(site): new portraits on about and home |
| 2026-12-20 | fef84bb | fix(home): keep the last hero plate inside its box |
| 2026-12-20 | ef89e04 | test(e2e): update site and a11y specs for the redesigned shell |
| 2026-12-20 | 0b24fad | style(site): align works, about and contact pieces with new tokens |
| 2026-12-20 | 53b4dea | feat(home): restyle home sections for the new palette |
| 2026-12-20 | fb20f01 | feat(home): live 3D exploded assembly hero |
| 2026-12-20 | 7f7afb9 | feat(site): restyle shell: floating nav, theme switch, chat, footer |
| 2026-12-20 | 2293cce | feat(site): drafting-sheet palette, button and hero styles |
| 2026-12-20 | f8f1e3b | feat(site): replace Poppins with self-hosted Inter variable |
| 2026-12-20 | 076bec4 | chore(deps): add three for the home hero scene |
| 2026-12-19 | 645a41d | #126 | feat/feedback |
| 2026-12-19 | 53ad11b | #125 | chore/drop-legacy-claude-workflow |
| 2026-12-19 | 9ac5781 | #124 | feat/monitoring-dashboard |
| 2026-12-19 | deaac5d | #123 | feat/api-client-packages |
| 2026-12-19 | 4d6ac2e | #90 | dependabot/github_actions/actions-f1056df22e |
| 2026-12-19 | 606948d | #115 | fix/unlock-error-refresh |
| 2026-12-19 | 67082fa | #122 | chore/release-no-npmrc-token |
| 2026-12-19 | 3c56406 | #117 | chore/release-verbose-publish |
| 2026-12-19 | 3d13ada | #116 | fix/release-no-changesets |
| 2026-12-19 | 508176a | #109 | fix/release-npm-version |
| 2026-12-19 | d4e8b09 | #107 | chore/release-trusted-publishing |
| 2026-12-19 | d3de711 | #106 | fix/unlock-gate-turnstile |
| 2026-12-19 | 34ce4c3 | #99 | code-review-2026-12 |
| 2026-11-08 | 43e9694 | - | Merge branch 'master' of https://github.com/ks-official-Sahan/Sahan |
| 2026-10-22 | 4992aee | - | Merge remote-tracking branch 'origin/feat/propertyfinder-kit' |
| 2026-10-22 | 4333d38 | #72 | feat/propertyfinder-kit |
| 2026-10-22 | 8476cb7 | #71 | feat/chat-kit-business-sites |
| 2026-10-21 | 3adadfa | #70 | feat/migrate-on-build |
| 2026-10-16 | fc6fc8a | #69 | feat/email-tracking |
| 2026-10-16 | f82ead6 | #68 | feat/cache-components |
| 2026-10-16 | 344861f | #67 | feat/prisma-migrate |
| 2026-10-16 | acdb7a6 | #66 | chore/version-media-kit-0.4.0 |
| 2026-10-16 | 50c3b8d | #65 | fix/media-kit-cloudinary-get |
| 2026-10-16 | 6402184 | #64 | fix/backup-prisma-name |
| 2026-10-16 | c217cfc | #63 | docs/pg18-upgrade |
| 2026-10-16 | 64e044b | #62 | fix/cache-redis |
| 2026-10-16 | eda727a | #61 | feat/db-backups |
| 2026-10-15 | 1a0eb19 | #60 | feat/e2e-suite |
| 2026-10-15 | 7cb8e5b | #59 | fix/auth-kit-cli-schema |
| 2026-10-15 | b67800d | #58 | chore/version-media-kit-0.3.1 |
| 2026-10-15 | cf4c584 | #57 | fix/media-kit-cjs |
| 2026-10-15 | 644e6b5 | #56 | chore/version-2026-10-15 |
| 2026-10-15 | e647ca0 | #55 | feat/ai-omniroute |
| 2026-10-15 | c261900 | #54 | chore/version-published |
| 2026-10-14 | d71ed62 | #53 | fix/auth-domains-recovery |
| 2026-10-14 | 3d4652e | #51 | fix/unlock-form-origin |
| 2026-10-14 | 1517b47 | #52 | chore/release-on-demand |
| 2026-10-14 | a39f83d | #50 | chore/env-example-complete |
| 2026-10-14 | 514553d | #49 | feat/media-app-multi-account |
| 2026-10-14 | 291d668 | #32 | dependabot/docker_compose/compose-images-3643a41a32 |


## Recent non-merge commits (last 60)

| Date | Hash | Subject |

| --- | --- | --- |

| 2026-12-20 | 3530b11 | feat(legal): PDPA policy pages, cookie consent banner, data request form |
| 2026-12-20 | 11392cb | chore(deps): bump anthropics/claude-code-action |
| 2026-12-19 | b575875 | fix(e2e): settle drawer before flick, scope works links to main, 24px feed toggles |
| 2026-12-19 | c6db669 | feat(admin): API clients dashboard, nav submenus, accurate skeletons, gateway headers |
| 2026-12-19 | e7f08bd | feat(backups): detail page and guided restore with safety backup and undo |
| 2026-12-19 | 6564c45 | test(feedback): unit and e2e coverage; docs; toast on status change |
| 2026-12-19 | 59eb98a | feat(feedback): admin list/detail/order UI, public form, page and home section |
| 2026-12-19 | 80b7849 | feat(feedback): dashboard tile and sidebar nav (wip) |
| 2026-12-19 | f907f6d | feat(feedback): moderation actions, public loader, rejected prune (wip) |
| 2026-12-19 | c64cc9b | feat(feedback): data model, permissions, submit API and emails (wip) |
| 2026-12-19 | 010f272 | ci: remove legacy claude-review.yml |
| 2026-12-19 | c160262 | fix(monitoring): CSP region guard and CodeRabbit findings; allow bot re-dispatch in PR review |
| 2026-12-19 | ed8fb0f | fix(monitoring): apply review findings and e2e fixes |
| 2026-12-19 | 23ea1b1 | feat(monitoring): dashboard, Product pages, incident history and live previews |
| 2026-12-19 | 383c463 | chore: version packages |
| 2026-12-19 | 74ac4f8 | test(monitoring): accept any remaining budget in the slow-send message |
| 2026-12-19 | a5b3aef | feat(monitoring): raise the enabled Monitor cap from 40 to 80 |
| 2026-12-19 | c2b971e | feat(cron): cap the QStash schedules at 950 messages a day |
| 2026-12-19 | dfe2ae8 | fix: apply review findings on the token reminder, API client order, slugs and alerts |
| 2026-12-19 | 075675b | test(e2e): find the Add monitor form in the Product's section |
| 2026-12-19 | 7f18ef6 | docs(admin): monitoring alert recipients, first Check, optional slug |
| 2026-12-19 | 8ec52a0 | feat(monitoring): automatic Product slug, forms close after a save, first Check on add, developers get alert emails |
| 2026-12-19 | 3bcdfa0 | ci(release): drop the placeholder npm token so Trusted Publishing is used |
| 2026-12-19 | 97ec0a0 | fix(api-clients): Configure pages refresh after a site save; expiry-day mail still goes after the hour |
| 2026-12-19 | b5dba3b | fix(api-clients): review follow-ups before the pull request |
| 2026-12-19 | 958afee | fix(unlock): a HEAD request keeps the refusal message; a successful unlock clears it |
| 2026-12-19 | 6a970d3 | ci(release): log npm's Trusted Publishing exchange during publish |
| 2026-12-19 | 5254811 | docs(glossary): add Package |
| 2026-12-19 | 69fe60e | fix(api-clients): Configure page renders when GitHub cannot be reached; e2e for rotation overlap |
| 2026-12-19 | a1ba204 | ci(release): publish versions already on master when no changesets are pending |
| 2026-12-19 | 7408550 | feat(github-feed): show the GitHub token's expiry and remind the owner before it |
| 2026-12-19 | 09c3977 | feat(api-clients): rotate a client secret with a 24-hour overlap |
| 2026-12-19 | 4371427 | feat(api-clients): usage chart on the Configure page |
| 2026-12-19 | 2a852f7 | fix(admin): a refused unlock attempt shows its error once |
| 2026-12-19 | 8e5c59a | fix(release): publish with the npm that Node 24 ships |
| 2026-12-19 | b4c3204 | chore: version packages |
| 2026-12-19 | d9cf170 | feat(api-clients): npm packages on the site and per client, Configure page, real counts on the contribution calendar |
| 2026-12-19 | 865bb94 | ci(release): publish through npm Trusted Publishing only, and on merge to master |
| 2026-12-19 | 4675396 | refactor(site): one ordered list of site domains; SITE_URL deprecated in favour of SITE_URLS |
| 2026-12-19 | 52c17cc | fix(admin): unlock gate accepts a person check from every site domain; Show button on the secret field |
| 2026-12-19 | f849155 | chore(auth-kit): version 0.15.0 |
| 2026-12-19 | dafb81b | test(e2e): known browser sees the login page after its session ends; a tampered cookie does not |
| 2026-12-19 | f19e525 | feat(auth): a known browser sees the login page when its session ends |
| 2026-12-19 | 01182aa | fix(monitoring): alert emails share an 8 s deadline, four at a time |
| 2026-12-19 | 5c2f1a3 | fix: code review tickets #92-#98 |
| 2026-12-19 | 8a76abe | fix(security): feed limit answers 429 only; pinned check decodes compressed bodies and keeps the timeout error |
| 2026-12-19 | de42313 | fix(security): review fixes for token purpose, rate limits, cron secret, monitor checks, password length |
| 2026-12-19 | 4317e4b | docs(glossary): API client, Link health, Fail mode, Sign-in link |
| 2026-12-18 | 84d4676 | feat(admin): API clients listed as cards |
| 2026-12-18 | 022ac56 | feat(admin): security.txt at the top-level path too; error and not-found cards centred |
| 2026-12-18 | 24ae9c5 | feat(admin): API client usage and history; corrections after review |
| 2026-12-18 | ce697dd | feat(admin): permissions per system page, email statuses, security.txt, and a round of fixes |
| 2026-12-18 | 1e44c17 | feat(email-kit): 0.8.0, delivery events match SMTP sends; clearer error causes |
| 2026-12-18 | 1d67124 | fix(ci): pack packages with a flag pnpm 9 accepts |
| 2026-12-18 | 75ca5ab | feat(admin): opened disclosures rise in; docs for layout, tables and skeletons |
| 2026-12-18 | ad72b2c | fix(about): cache GitHub stats so the page survives revalidation |
| 2026-12-18 | 628ae80 | feat(admin): tables fold on phones; matrix, audit and media fit every width |
| 2026-12-18 | 6cff237 | feat(admin): one content column, layout-matched skeletons, visible media fields |
| 2026-12-18 | 3355524 | fix(admin): a collapsed editor card keeps padding under its title |
| 2026-12-18 | 64bb396 | feat(admin): redesign every inner page on one header, table and button system |

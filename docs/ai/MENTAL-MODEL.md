# How this system works (plain English)

For the owner. What runs where, who can do what, and what happens when you ship.
Last updated: 2026-12-20

Technical detail: [ARCHITECTURE.md](ARCHITECTURE.md), [FLOW.md](FLOW.md). Operator guide: [`docs/admin.md`](../admin.md). Backups: [`docs/backups.md`](../backups.md). Legal pages and data requests: [`docs/legal.md`](../legal.md).

## The two halves

1. **Public site.** The portfolio anyone can visit: home, works, blog updates, CV, contact, feedback, privacy and cookie pages. Most content comes from the database. If the database is down during a normal request, the last good page keeps being served. If no database is configured at build time, the site falls back to built-in default text.
2. **Admin panel.** Lives under `/admin`. You edit works, blog posts, media, site settings, and see leads, chat conversations, audit history and backups. Every change is checked for permission before it runs, and every change is written to an audit log in the same database step.

The site is one Next.js app. Admin and public share code, but admin pages sit behind sign-in and extra gates.

## Who can do what

Roles, from most to least powerful:

- **DEVELOPER**: built into the code (`SUPER_ROLE` in `lib/auth/kit-config.ts`). Only a DEVELOPER assigns or manages this role.
- **SUPER_ADMIN**: built into the code (`MASK_ROLE`). Restore backups needs the `restoreBackups` permission, which is set in the role matrix.
- **MANAGER** and **EDITOR**: editable. Their permissions come from a matrix stored in the database (the Roles page). Changing the matrix changes what they can do.

If an admin page is not allowed for you, the page looks like it does not exist (a plain "not found"). That is on purpose: it does not reveal the admin area to strangers.

Sign-in can ask for a second step (authenticator, passkey, recovery code, or emailed code). Admin sign-in also needs the unlock step described in `docs/admin.md`.

## Where data lives

- **Postgres database** (through Prisma): everything that matters. Content, leads, chat history, users, sessions, audit log, monitors, feedback, webhook logs. One schema, managed by migration files in `prisma/migrations/`. Never edit an existing migration file; add a new one.
- **Redis (Upstash)**: short-lived helpers. Cache for public pages and rate-limit counters. Cache purge calls time out after 1.5 seconds (`lib/cache/invalidate.ts`).
- **Object storage (S3-compatible)**: uploaded media files, and the nightly encrypted backup copies. Signing code lives in `packages/media-kit`.
- **Your browser**: a consent cookie that records your cookie choice, and a session cookie for sign-in. The site's own page-view counting is cookieless. Vercel Analytics only loads after you accept.

Secrets (passwords, keys, database URLs) live in environment variables. The template lists every one and what it is for: [ENV.template.md](ENV.template.md). Never paste a secret value into a chat, doc, or commit.

## What a visitor's form becomes

Contact, feedback and privacy-request forms all follow the same path:

1. The browser checks the form, and the server checks the request came from your own site (cross-site posts are refused).
2. Too many requests from one visitor or in total: the form says try later.
3. The server checks the form fields and a bot-check (Cloudflare Turnstile).
4. The message is saved as a lead (or as feedback).
5. After the reply is sent, email goes out: a note to you, and for contact an auto-reply. Email runs in the background, so a mail failure does not make the visitor's form fail.

Privacy requests (access, correction, deletion) are saved as leads with a special tag. Deleting a lead removes the lead row, but the audit log keeps the name and email from the delete (`lib/actions/leads.ts`). Audit rows are pruned after 365 days by default. Read [`docs/legal.md`](../legal.md) before answering one.

## Cookies and consent

- First visit: a banner asks. Accept gives full consent for a year. Decline is remembered for 12 hours, then asked again.
- Turning consent off reloads the page so scripts that already ran stop.
- Analytics and speed tools load only after you accept.

## Chatbot

A visitor chat box answers from the site's own content, using an AI provider you configure. Chat sessions are stored as conversations you can review in the admin. Rate limits apply per visitor. It can be switched off completely with a setting.

## What happens when you ship

Deploys are triggered by a push to `master`. Two hosts build from it: Vercel (production only runs migrations when `VERCEL_ENV` is production) and Hostinger (set `MIGRATE_ON_BUILD=true` there). A Docker workflow builds container images on `master` and on version tags.

The production build does, in order:

1. Applies any pending database migrations (`scripts/migrate-on-build.mjs`). A migration failure exits the build with an error.
2. Resizes photos.
3. Builds the Next.js app.
4. Syncs the scheduled jobs in QStash (`scripts/qstash-schedules.mjs`). The job list lives in that file.

Migrations run before the new code is live. Keep migrations additive when you can, and check the build log after each push.

## Scheduled jobs

Scheduled jobs are run by Upstash QStash, which calls `/api/cron/*` routes with a secret. Vercel Cron is not used (`vercel.json` has no crons). The schedule includes:

- **Every 15 minutes**: uptime monitors check your listed sites, and scheduled posts that are due go live.
- **Nightly, 02:20 UTC**: encrypted database backup.
- **Nightly, small offsets after 02:00 UTC**: blog publish, session cleanup, audit log pruning, sign-in link cleanup, link health check, token expiry.

## Backups

- Every night, a snapshot of the database goes to the backup bucket (`/api/cron/backup`). A backup with no manifest is treated as unfinished.
- Backups leave out `user_sessions` (`lib/backup/backup.test.ts` excludes it).
- To restore: the Backups page in the admin. A pre-restore safety backup is taken first (`docs/backups.md`). Restore keeps current users, roles, sessions, MFA, audit and migration tables, and replaces the rest. Treat it as a last resort.
- Never restore into the live database to test. Use a scratch database. Details: [`docs/backups.md`](../backups.md).

## Monitoring

- The Monitors page in the admin lists sites you watch. A job checks them every 15 minutes and records each check. Failures open an incident.
- Old check records are pruned automatically (`monitors` prune job).
- Link health checks run nightly to catch broken project links.
- Audit log shows who changed what, and when.

## Email

- Outbound mail goes through a provider chain: Brevo API first, Resend second, Brevo SMTP last (`lib/email/index.ts`). Provider order can be changed in the email settings. Webhook routes exist for Brevo and Resend.
- The owner notification goes to the addresses in `RESEND_RECIPIENT_EMAILS`. If that list is empty, no owner email is sent. Check the Leads page, not your inbox alone.
- Production refuses to start with the "capture" email mode, so mail cannot silently vanish in production.

## Rules you can rely on

- Every admin action is permission-checked before it runs.
- Every change and its audit entry are saved together, or not at all.
- Production will not start with a missing or weak auth secret.
- Rules for AI coding agents live in [`AGENTS.md`](../../AGENTS.md). Hard limits: [CONSTRAINTS.md](CONSTRAINTS.md).

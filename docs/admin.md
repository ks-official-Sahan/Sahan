# Admin panel: operator guide

This is for whoever runs the site day to day: the owner or a developer
setting up a new environment. For the design and the reasoning behind every
rule below, see `docs/plan/admin-cms-adr.md`. For the last security pass, see
`docs/plan/admin-cms-security-review.md`. The public read-only API is described
in [`docs/headless-api.md`](headless-api.md).

The page editor, blog, projects, experience, services and skills are backed by
the CMS. Collection mutations invalidate the public pages, headless API and
cached reads that use the changed collection.

## First-time setup

1. Copy `.env.example` to `.env.local` and fill in at least `DATABASE_URL`
   plus every variable marked `(admin)`. Run
   `pnpm exec tsx scripts/check-env-example.mts` any time you add a new
   variable to `lib/env.ts` — it fails if `.env.example` and the code
   disagree, and it never prints a value.
2. `ADMIN_EMAIL` / `ADMIN_NAME` / `ADMIN_PASSWORD` seed the first owner
   account (role `DEVELOPER`). The password is temporary — change it on
   `/admin/account` on first sign-in.
3. `AUTH_SECRET`, `INTERNAL_SIGNING_SECRET`, `MEDIA_SIGNING_SECRET`,
   `MAINTENANCE_BYPASS_SECRET`, `ADMIN_LOGIN_UNLOCK_SECRET`, `CRON_SECRET`:
   random values, at least 32 characters (the two unlock/bypass secrets can
   be as short as 12). Generate with `openssl rand -base64 32` or similar.
   Production refuses to start with a missing or short value once
   `DATABASE_URL` is set. `MAINTENANCE_BYPASS_SECRET`,
   `ADMIN_LOGIN_UNLOCK_SECRET`, `MEDIA_SIGNING_SECRET` and `CRON_SECRET` are
   optional: each feature is off while its secret is unset.
4. Apply the committed migrations (`prisma/migrations/`) to the dedicated
   `sahan` schema with `pnpm db:migrate` (`prisma migrate deploy`: it only
   applies pending migrations, never resets). Never point `DATABASE_URL` at
   a shared schema. To change the schema: edit `prisma/schema.prisma`, run
   `pnpm db:migration <name>`, review the SQL it writes, commit it, then
   `pnpm db:migrate`. CI applies every migration to a fresh schema and fails
   when the result differs from `schema.prisma`. Production applies them on
   its own at build time; see "Migrations on deploy".
5. To initialize the works collections from the checked-in defaults, run
   `pnpm db:seed-collections`. It is idempotent and fills only empty
   collections. It seeds projects, experience, services and skills; review
   the content before running it against a database that already has editorial
   data.

## Unlock and sign in

The admin panel is hidden behind two independent gates, both enforced in
`proxy.ts` before any page renders:

1. **Unlock.** `/admin` answers a 404-shaped "locked" page to anyone without
   a valid unlock cookie (signed, httpOnly, 2 hours). Two ways to get one:
   - a **sign-in link** (below), the everyday way;
   - the **break-glass form** at `ADMIN_UNLOCK_PATH`, for when no valid link
     is at hand (expired, email down). Type `ADMIN_LOGIN_UNLOCK_SECRET` into
     its password field (or let a password manager fill it; it is saved for
     the username `admin-unlock`). The form POSTs, so the secret never lands
     in a URL, browser history, address-bar suggestions or request logs.
   Both are rate-limited per IP; repeated wrong secrets lock you out for a
   while. With `ADMIN_LOGIN_UNLOCK_SECRET` unset this gate is off:
   `/admin/login` is public and only the sign-in gate below applies.

   The old `https://<site>/admin?secret=<ADMIN_LOGIN_UNLOCK_SECRET>` link
   works only while `ADMIN_UNLOCK_PATH` is unset, and logs a warning each
   time. It leaves the secret in browser history and logs: set
   `ADMIN_UNLOCK_PATH`, then rotate `ADMIN_LOGIN_UNLOCK_SECRET`.
2. **Sign in.** Once unlocked, `/admin/login` is a normal email + password
   form (plus MFA if the account has it turned on, from `/admin/account`).
   A wrong password does not reveal whether the email exists.

**Sign-in links** unlock the login page without the secret ever being in a
URL. Copy one from **Account → Sign-in link** (or **Users → Sign-in link**
to send a team member), bookmark it, or use the **Sign in again** button in
the "signed out" email. A sign-in link looks like `https://<site>/s/<code>`;
opening it sets the same 2-hour unlock cookie and goes to `/admin`. It does
not sign anyone in. Links last `ADMIN_SIGN_IN_LINK_DAYS` days (default 14,
at most 90) and cannot be revoked one by one: rotating
`ADMIN_LOGIN_UNLOCK_SECRET` (or `AUTH_SECRET`) ends every link at once.
The new-inquiry email's "Open in the admin" button is a sign-in link too.

**The new-device alert carries one as well.** When someone signs in from a
device the account has not used before, the alert email has a "Sign in" link
that opens the login page, with the date it stops working. If the link cannot
be made, the alert still goes out without it. Sending it restarts that
account's renewal clock (below). A sign-in from a known device sends no alert.

A browser that was signed in during the last 30 days is a known browser: when
its session expires or is ended, it sees the login page with a notice saying
so, not the 404. Signing out by hand removes that, and so does rotating
`ADMIN_LOGIN_UNLOCK_SECRET`. Any other browser still gets the 404.

**Automatic renewal.** Each account's last link time (`users.signInLinkSentAt`)
is set when an admin emails it a link, when its owner emails or copies their
own link on Account, and on account creation. The daily
`/api/cron/sign-in-links` job (also **Settings → Renew sign-in links**)
emails a fresh link once the last one is 3 days from expiry, to enabled
accounts that signed in (or, never signed in, were created) within 60 days;
dormant accounts get nothing until someone sends one by hand. At most 50
emails per run, oldest link first; each account is claimed before its email
goes out, so a retried or overlapping run never sends twice, and a failed
send is retried the next day. Renewals have no CC copy and are audited as
`auth.sign_in_link.renewed`. Off while the hidden-login gate is off. A link
copied from **Users → Sign-in link** is not tied to anyone, so it does not
reset a teammate's clock.

Emailed and copied account links are short as well: `/a/<token>` for
invitations and password resets, `/e/<token>` for email-change
confirmations. Each redirects to its page (`/admin/set-password`,
`/admin/confirm-email`) after the proxy checks the token's signature; links
in the old long form still work until they expire. The one-letter paths
`/a`, `/e` and `/s` are reserved, so no public page may use them.

**Copies of account emails.** With `EMAIL_CC` set (comma separated) and
**Settings → Email routing → Copy account emails** on, every invitation,
new-account and password-reset email also goes to those addresses as a
copy marked "Copy:", with every link left out: an invite or reset link lets
whoever holds it take the account, so only its recipient gets it. The copy
is sent after the original is delivered and never delays the action.
Invitation, new-account and reset emails also carry a sign-in link, so the
recipient can find the login page later.

**Creating a user.** "Create user" emails the single-use invitation link by
default, so the person sets their own password. The other choice, "Show me a
one-time password", generates a password, shows it to you once (copy it then)
and never emails it; the person must change it at first sign-in. Nobody types
a password for someone else.

**Which domain links use.** Every emailed or copied link (invites, resets,
sign-in links, the new-inquiry button) uses the first domain in `SITE_URLS`
that answers `/api/health` as this app; if none does yet (for example a
deployment from before the route existed), the first that answers at all;
otherwise the first listed. The list is `SITE_URLS`, then `SITE_URL`, then
the site's own domains (`DEFAULT_SITE_URLS` in `lib/site/active-url.ts`):
`sahansachintha.com`, `sahansachintha.vercel.app`, `sahansac.vercel.app`,
`sahans.vercel.app`. Canonicals, the sitemap and robots.txt use the same
active domain. In production, any other domain attached to the Vercel
project gets a `308` redirect (path and query kept, cached for an hour) to
the active one; only `GET`/`HEAD` pages, never `/api/*`. To add a domain
(for example `sahansac.com` once bought and attached), set
`SITE_URLS=https://sahansachintha.com,https://sahansac.com`: `SITE_URLS`
goes in front of the defaults, so name the primary first.
Never list a domain you do not own: every listed domain is trusted for
sign-in, passkeys and Turnstile. The
answer is cached for five minutes (one minute when no domain is healthy) in
Redis, so one probe serves every instance. Emails, copied links and redirects
use that answer. Public pages keep the address they were built with, to save
Vercel Active CPU. The monitors job (every 30 minutes) checks the domains, and
when another one is active, and a second check in the same run agrees, it
rebuilds the pages with it. Without that job, pages follow within a day or on the next deploy. The
request's own Host header is never used.

If you're locked out of both (secret lost, cookie expired, no browser
access), see "Break-glass" below.

### Second factors

**Account → Authenticator app, passkeys and recovery codes** sets up the
strong factors. With one of them, signing in asks for it after the password:

- **Authenticator app:** a 6-digit code (TOTP). Scan the QR code, then
  confirm with a code. Each code works once.
- **Passkey:** fingerprint, face, device PIN or a security key. Passkeys work
  on every site domain (`SITE_URLS`, `SITE_URL` and the defaults above;
  `sahansachintha.com` also with `www.`), and on
  `http://localhost:3000`/`3001` in development. Never on Vercel preview
  domains. A passkey works only on the domain where it was added, so add one
  on each domain: then, when the primary domain is down, you sign in with a
  passkey on a backup domain. Account → Passkeys names the other domains.
- **Recovery codes:** ten single-use codes, shown once when the first strong
  factor is added. Make new ones from the same section; the old ones stop
  working.

At sign-in, the second step shows one method: the one used last on this
browser, else the strongest that works here (passkey, authenticator app,
emailed code). **Try another way** lists the others. The emailed code is sent
only when chosen. Recovery codes are never the method shown first: they join
**Try another way** after two failed tries, or straight away when no other
method works on this device.

**Passkey sign-in** (Settings → Passkey sign-in, `DEVELOPER` only, off by
default) adds **Sign in with a passkey** to the sign-in page. The browser lists
the passkeys saved on the device for this site and each person picks their own,
so a shared device works. The passkey must check a fingerprint, face or device
PIN, so it replaces both the password and the second step, and counts as strong
MFA. The unlock cookie, a per-address limit (`passkey-sign-in:ip`), the
disabled-account check, the new-device email and the audit log still apply.
Passkeys added before this change may not be discoverable; add them again if
the browser does not offer them.

Removing a factor or making new recovery codes asks for the password again.

A `DEVELOPER` can reset someone else's second factors from **Users → (user) →
Second factors**: the authenticator app, one passkey, the recovery codes, or
everything. It asks for the developer's own password, signs the person out
everywhere when an app or passkey goes, and emails them. A `DEVELOPER` or
`SUPER_ADMIN` left without an app or passkey must set one up again before using
the admin. **Sign out everywhere** in the same sheet ends sessions without
touching the factors.
Adding the first strong factor signs out every other session.

`DEVELOPER` and `SUPER_ADMIN` must have an authenticator app or a passkey
(`strongMfaRoles` in `lib/auth/kit-config.ts`):

- Until they add one, the account page is the only page they can open, and
  actions and admin API routes refuse them.
- Everyone, these roles included, may still choose the emailed code at
  sign-in while "Two-factor sign-in" is on in the account page.

## Auth engine

Sign-in runs on Better Auth through auth-kit (`lib/auth/engine.ts`).
auth-kit's `authorize` still decides who gets in (lockout, IP limits, emailed
codes, known-device email, audit); Better Auth only issues the session, a
`user_sessions` row whose `token` is the SHA-256 of the session cookie. No Better Auth
route is mounted: sign-in and sign-out are server actions calling
`auth.api`, and `/api/auth/*` other than `expire` and `session-status`
answers 404. Everything else reaches the engine through
`lib/auth/engine.ts` and `lib/auth/session-cookie.ts`. To switch to next-auth,
run `node packages/auth-kit/bin/auth-kit.mjs engine next-auth --write` (after
`pnpm --filter @sahan-sac/auth-kit build`), then swap the `better-auth`
dependency for `next-auth`; the database stays as it is and everyone signs in
once more.

## Roles and permissions

Roles are rows in the `roles` table, managed at **Roles and permissions**
(`/admin/roles`, DEVELOPER and SUPER_ADMIN). Four are built in and cannot be
deleted: `DEVELOPER` (rank 0: every permission, in code, so no edit can lock
the owner out), `SUPER_ADMIN` (rank 5, see below), `MANAGER` (rank 10) and
`EDITOR` (rank 20). **Add a role**
takes a name (capital letters, digits, underscores; fixed once created), a
label, a description and a rank from 1 to 1000, and starts with no
permissions: tick them in the matrix below it.

The rank is the hierarchy: a role manages, invites and assigns only roles
with a higher rank number, never its own rank or above. A custom role at 30
sits below Editor; one at 15 sits between Manager and Editor. A role can be
deleted once nobody holds it, and deleting it cancels its open invitations.
Role and matrix changes are audited (`role.created`, `role.updated`,
`role.deleted`, `rbac.matrix.updated`) and apply within a minute
(cached in Redis for 60 seconds, dropped on every change).

The rule that doesn't change: every Server Action and every
`app/api/admin/*` route checks a permission before doing anything, and a
missing permission looks like a missing page (404), never a 403 — an
unauthorized admin surface should never confirm it exists.

**Upgrading the database after an auth-kit update**: run
`pnpm exec prisma db execute --file packages/auth-kit/prisma/upgrade.sql`
before deploying the new code (`auth-kit doctor` says whether it is needed).
It converts the old `Role` enum, adds the shared session columns and ends any
session still storing a raw token, keeps every other row, and does nothing on
a second run. Older code cannot write roles to a converted database, so
deploy right after.

## Super admins

`SUPER_ADMIN` is the client's top role. Only a developer can give it, and its
permissions are fixed in code (`FIXED_GRANTS` in `lib/auth/kit-config.ts`),
so no matrix edit widens or narrows them: every permission except clearing
the cache, running cron jobs, security status and integration health, the IP
allowlist, and the developer-only AI permission `manageAiProviders` (credentials,
paid use, provider limits and prices). Its rank keeps it from managing,
signing out or deleting developers and other super admins, and in the matrix
it changes only roles ranked below it, granting only what it holds.

After deploying this release run the database upgrade and then
`pnpm db:seed`, which adds the SUPER_ADMIN row and gives
`manageChatbotTraining` to every role that held `manageChatbot`.

Four system pages have their own permission since seed version 5, each split
out of `manageSettings`: `viewEmails` (Emails and the Brevo diagnostics),
`manageWebhooks`, `manageApiClients` and `manageBackups`. `manageSettings`
now covers Settings alone. Developers and super admins hold all four in code.
Any other role that held `manageSettings` gets the four when `pnpm db:seed`
runs, and cannot open those pages until it has. MANAGER does not get them by
default.

`restoreBackups` (seed version 6) restores a backup from Admin > Backups and
undoes a restore. Only developers and super admins hold it, in code; it is
never grantable to an editable role. See docs/backups.md.

The AI permissions (seed version 7) are `viewAi`, `manageAi` and
`manageAiProviders`. Developers and super admins hold `viewAi` and `manageAi`;
`manageAiProviders` is for developers only and can never be granted to a role.
Managers and editors hold none of the three. Run `pnpm db:seed` after deploying
this release.

The media account permissions (seed version 8) are `manageMediaAccounts`
(developers and super admins) and `revealMediaCredentials` (developers only).
Neither can be granted to a role. Run `pnpm db:seed` after deploying this
release. What each may do is in "Media accounts".

## Vulnerability reports (security.txt)

`/.well-known/security.txt` (RFC 9116, `app/.well-known/security.txt/route.ts`)
tells a researcher where to report a problem. It points at the public contact
page, so no private address is published, and its `Expires` date renews itself
(always at least 150 days ahead). It stays reachable in maintenance mode. `/security.txt`
serves the same file for scanners that only check the top-level path. A
security.txt managed in a CDN or DNS dashboard for the same domain would be
served instead of this one.

## Dashboard and site analytics

The dashboard is planned per viewer (`lib/admin/dashboard-plan.ts`).
Permissions decide which widgets exist: a widget whose data the viewer cannot
read is never rendered or queried. The role decides the order: DEVELOPER
opens on system health and access, SUPER_ADMIN on traffic and inquiries,
MANAGER on growth, EDITOR on quick actions and the blog pipeline. A custom
role gets the focus its permissions suggest (sessions or system status:
operations; analytics or leads: growth; otherwise content).

Site analytics are first-party and need Redis. Every public page sends one
beacon per route change to `POST /api/collect`, which counts the view after
answering 204. The beacon sets no cookie and stores no IP address or user
agent. A visitor is a daily hash of the IP and user agent under a random salt
that expires after two days, so visitors cannot be linked across days.
Browsers that send Do Not Track or Global Privacy Control, and bots, are not
counted. Ninety days are kept. The country comes from `x-vercel-ip-country`
(or Cloudflare's `cf-ipcountry`), so it reads "Unknown" in local
development. Reading analytics needs `viewAnalytics`: DEVELOPER and
SUPER_ADMIN hold it in code, and `pnpm db:seed` (seed version 3) gives it to
MANAGER.

## Add a user

`/admin/users` → "Invite user" (needs `inviteUser`; an `EDITOR` account, if
you have one with elevated invite rights, can only invite other `EDITOR`s).
The invite is a one-time signed link, expires, and the new user sets their
own password on first use — nobody ever sees or sets another person's
password directly. To change an existing user's role or disable them, use
the same page (`manageUsers`); the system refuses to demote, disable or
delete the last enabled `DEVELOPER`, so you can't lock yourself out of user
management entirely.

## Edit the public pages

Open Content. Each page lists its sections; a section is saved as a draft, previewed,
published, and can be put back to an earlier version.

- **Pages:** Home, About, Works, Updates, Contact, Feedback, CV and Privacy request.
- **Show or hide sections** is a section of its own on Home, About, Works, Contact and
  CV. A part that is switched off keeps its words, and its text also leaves the
  chatbot's Knowledge. The order of the sections is fixed.
- **Site-wide** holds what every page shares: your role, employer, location and
  education, your other names and online accounts, the menus, and the search titles
  and descriptions. It needs the "manage settings" permission. It has no preview of its
  own: identity drafts show in the previews of the other pages, menus and search titles
  only once published.
- Publishing a Site-wide section refreshes every public page, which uses Vercel ISR
  write units. Collect small changes and publish them together.
- **The client feedback section** on Home, About and Works is edited once, on Feedback.

Still in the code: the email, phone and legal name (`config/site.ts`), the four legal
pages, the consent line and field names of the feedback form. The "not found" page
always shows the default menus, because reading them would make it answer 200.

## Restore a content version

Every CMS section (`ContentBlock`) and every collection publish keeps its
previous versions. On the section's edit page, open version history and pick
"Restore" on the version you want back — this writes a new draft from that
version's data (never a hard rewrite of history) and still runs the same
publish flow, so publishing the restored draft is a separate, explicit step.
A field that was added since then gets its default text. If the version still
does not pass the current schema (a limit was tightened, for example), the
restore is refused with a message saying so, rather than silently dropping data.

## Rotate a secret

All of the secrets in `.env.example`'s "Auth and signing" block can be
rotated independently, at different costs:

- `AUTH_SECRET`: rotating this signs everyone out (all sessions, all unlock
  and bypass cookies become invalid) and invalidates every outstanding
  invite/reset link. Use it if you suspect a session or link leaked.
- `MEDIA_SIGNING_SECRET`: rotating this invalidates every signed `/media/*`
  URL currently cached or shared (browsers, CDNs). Public pages regenerate
  new signed URLs on their next render; nothing breaks, but any externally
  saved media link stops working.
- `MAINTENANCE_BYPASS_SECRET`, `ADMIN_LOGIN_UNLOCK_SECRET`: rotating either
  signs everyone out of that specific bypass/unlock cookie only. Rotating
  `ADMIN_LOGIN_UNLOCK_SECRET` also ends every sign-in link (`/s/...`). Do this on
  its own schedule, or immediately if the secret leaked (e.g. pasted in the
  wrong chat).
- `CRON_SECRET`: rotate on Vercel and in `.env.local`/the deployment's env
  vars together — the two values must match, or every scheduled cron call
  starts failing its own auth check (fails closed, so nothing runs instead
  of running unauthenticated).
- `INTERNAL_SIGNING_SECRET`: used for internal HMACs (e.g. the contact form's
  IP hash). Rotating it just means IP hashes from before the rotation no
  longer match hashes computed after — low-stakes, rotate whenever.
- `TURNSTILE_SECRET`: rotate in the Cloudflare dashboard (Turnstile > widget >
  Settings), then update Vercel. Until both match, `/api/contact` rejects
  every submission (fails closed, visitors fall back to email/WhatsApp) and
  admin sign-in and password reset reject every attempt. If that locks you
  out, remove `TURNSTILE_SECRET` from Vercel and redeploy: unset, the admin
  forms skip the check. `TURNSTILE_HOSTNAMES` (default: the hostnames of
  `SITE_URLS`) must list every hostname the forms are served on, production
  only, never localhost.

General rule: every secret is read once from `env` at the route/action
boundary and passed as an explicit parameter into the function that uses it
(never read from inside a shared pure function) — so rotating a secret never
requires a code change, only an env var change and a redeploy/restart.

### Rotation checklist

Whenever a secret leaks, is due for a scheduled rotation, or an employee
with access leaves:

1. Generate the new value (`openssl rand -base64 32`, or per-secret length
   above).
2. Set it in Vercel's Environment Variables (and `.env.local` for anyone
   running the admin panel locally).
3. Redeploy (or restart the local server) so the new value is read.
4. Confirm the effect matches the table above (e.g. rotating `AUTH_SECRET`
   should sign you out — sign back in to confirm).
5. Note the rotation date somewhere outside this repo (a password manager
   entry, a ticket) — this file intentionally never records when a secret
   was last rotated, since that alone tells an attacker something.
6. If the leak was `CRON_SECRET`, also check `/admin/audit` for any cron job
   run you didn't expect around the leak window.

## AI setup

The AI setup is managed in the admin panel: which providers run, in what order,
with which models, paid use, limits and switches. It replaces most of the AI
environment variables. Each setting follows the environment until someone saves
it in the panel; from then on the saved value wins. Keys still come from the
environment unless one is saved on Providers.

Super admins and developers can both open the AI pages. Managers see only Topics,
Blog writer and Chatbot; editors see only Topics.

### The AI pages

The sidebar group **AI** holds:

| Page | Address | What it does |
| --- | --- | --- |
| Overview | `/admin/ai` | Who answers each purpose now and who is tried next. Open provider incidents, limits at 80% or more, providers waiting for a decision on prompt training, and environment variables that no longer have an effect. |
| Providers | `/admin/ai/providers` | One row per provider: status, switch, paid use and health. A provider's page holds its credential, models and prices, limits, strict limits and live test. Voyage is listed under Search. |
| Chains | `/admin/ai/chains` | The order of providers and models for Blog and Chat. |
| Activity | `/admin/ai/activity` | The request log, and usage analytics: usage against limits, cost, time per request and trends. |
| History | `/admin/ai/history` | The latest 100 saved versions, who saved them, compare, and restore. |
| Topics | `/admin/ai/topics` | The Topic queue. See "Writing posts with AI" below. |
| Blog writer | `/admin/ai/blog` | Blog AI on or off, the Topic queue's daily schedule, and the guidance. |
| Chatbot | `/admin/chatbot` | Overview, Conversations, Training, Knowledge (what the chatbot may use), Improvements (Draft answers), Settings (the chatbot switch, tone, personality, reply length, greeting, suggested questions, the pages that show it, daily limit and guidance), and Playground (try unsaved settings, saved test questions, the attack set). See "The chatbot and its Knowledge" below. |

Permissions for each action:

| Action | Holders | Unlock needed |
| --- | --- | --- |
| See Overview, Providers, Chains, Activity, History | `viewAi`: developers, super admins | No |
| Save, replace or delete a saved credential | `manageAi`: developers, super admins | Yes |
| Reveal or copy a credential, Re-encrypt | `manageAiProviders`: developers | Yes |
| Paid use, prompt-training permission, provider limits, strict limits, prices | `manageAiProviders`: developers | Yes |
| Model limits | `manageAi`: developers, super admins | No |
| Chains (Blog excepted), provider on or off, restore | `manageAi`: developers, super admins | Yes |
| Blog chain, Blog writer on or off | `manageAi`: developers, super admins | No |
| Topic queue's daily schedule | `publishBlog`: managers and up | No |
| Live test | `manageAi`: developers, super admins | No; a paid provider asks first |
| Chatbot on or off | `manageChatbotTraining`, and `manageSettings` or `manageChatbot` | No |
| Read conversations | `viewChatHistory` | No |
| Delete a conversation, use the Playground | `manageChatbot` | No |
| Training entries, Knowledge, Draft answers | `manageChatbotTraining` | No |
| Draft answer from a lead | `manageChatbotTraining` and `viewLeads` | No |
| Weekly drafts and AI-written lead drafts on or off | `manageChatbotTraining`, and `manageSettings` or `manageChatbot` | No |
| Record the privacy wording, start or stop conversation deletion | Developers with `manageChatbot` | No; typed confirmation |

The rule for credentials differs by role, see below. Each action checks its
permission before anything else. A Server Action without the permission answers
"You do not have permission to do that." The admin API routes answer "not found",
never 403.

### Unlock

Sensitive AI actions need an unlock. Enter a code from an authenticator app, or
use a passkey (fingerprint, face or PIN). Emailed codes and recovery codes are
not accepted here. One successful check opens a window of 30 minutes in this
sign-in session. The page shows the time left and a **Lock now** button. Signing
out, or revoking the session, also ends the window.

If an action needs the window and it is closed, the page asks for an unlock and
then sends the same action again. Both roles must have an authenticator app or a
passkey. Anyone without one is sent to Account security to add it.

### Saving a credential

Only a super admin or a developer can save a credential. Super admins may add,
replace and remove a saved set, but never see any part of it: no value, no hint
and no length. They always enter the whole set. Developers also see the last 4
characters of each secret field. **Reveal** shows one field for 30 seconds, and
**Copy** works the same way and counts as a reveal.

1. Open the provider's page and unlock.
2. Enter every field the provider needs. A super admin enters all of them each
   time. A developer may leave a stored field as it is.
3. Save. The page first runs the free key check (the provider's model list or key
   endpoint, never a prompt). If the check fails, you can still save after a
   second confirmation, because a provider may simply be down.

A saved set replaces the environment's set completely; the two are never mixed.
A Claude subscription token (a value starting `sk-ant-oat`) is refused. Saved
addresses must use https and a public host. Removing a saved set asks you to type
the provider's name. After that the environment's credential takes over, if there is
one, or the provider stops.

Saving needs `AI_CREDENTIALS_KEY` (32 characters or more). Without it, saving is
off and the page says why; credentials from the environment still work. If a saved set cannot be
opened, the environment's credential is used, and Overview and Providers show an error.
Every save, reveal and removal is audited with the provider and the field name,
never the value.

### Chains

Blog and Chat each follow the Main chain, use a Default chain, or have their own
Custom chain. A chain is an ordered list of providers, each with its models and
an effort for models that accept one. The order shown is the order used. A
provider that has just failed moves behind the healthy ones for a while.

Entries that cannot run stay visible with a reason: `off`, `not_configured`,
`needs_paid_use`, `trains_on_prompts`, `limit_reached` or `unknown_model`. Before
you save, the page shows the resulting order. If a paid model would start
running, the confirmation names it.

### Paid use and prompt training

A developer sets both answers for each provider. They are on **AI → Providers**
in the provider's row, and on the provider's own page. **AI → Chains** also
shows an "Allow" button on a model that is skipped for one of these reasons.
Each change asks first and needs the MFA window. Other roles see the answers
but cannot change them.

A saved answer always wins over the environment. `AI_ALLOW_PAID` and
`OPENROUTER_ALLOW_PAID_MODELS` are only defaults: they apply while the answer is
"Follow the environment". One exception: a paid OmniRoute route named in the
environment also needs `OMNIROUTE_ALLOW_PAID` and `AI_ALLOW_PAID`. To use a paid
route without them, add it to a saved chain.

A provider whose terms may let it train on prompts is blocked for Chat until a
developer allows it. Providers already answering chat keep doing so after this
release, with a warning on Overview. A provider added later starts blocked.
Voyage starts blocked too.

### Limits and strict limits

Some providers start with a daily limit just under what they give away, so
nothing has to be set to stay free. Figures were read on 2026-12-26:

| Provider | The provider's free allowance | Limit here with nothing saved |
|---|---|---|
| Cloudflare Workers AI | 10,000 neurons a day for the account | 9,500 neurons a day (strict) |
| Groq | 100 requests and 200,000 tokens a day for each model | 95 requests and 190,000 tokens a day for each model |
| OpenRouter (both keys) | 50 requests a day over all `:free` models | 47 requests a day over all `:free` models |
| Voyage | 200 million tokens, once | 180 million tokens in total (strict) |
| Gemini, NVIDIA | No figure is published | None. Set one on the provider's page |

A saved daily limit replaces the default for that measure only. Days are UTC.
Only this site's use is counted: if another app uses the same account, set a
lower limit. A Cloudflare model this site has no rate for is counted at
Cloudflare's highest rate, so it stops early and never late. Cloudflare's
neurons can be set lower, or up to 10,000, and cannot be removed.

Mistral is a paid provider since its Free mode stopped including API use. It
joins a chain only when a developer allows paid use on its page.

Limits cap requests, tokens (input plus output) and estimated cost, per day or
per month. A developer sets them on a provider. A super admin may also set them
on a model. A model's limit cannot be higher than its provider's, and if the
provider's is lowered, the lower one applies. A cost limit needs a known price.

Limits are read when a chain is resolved. At 80% developers get one email per
limit and period. At 100% the chain moves on to the next model. Every cost is an
estimate. The provider's invoice is the record.

Strict limits (developers only) cap requests or tokens per minute, day, month or
for all time. The largest possible use of a request is reserved before it is sent,
and corrected to the real use afterwards. If the counter cannot be read or
reserved, the request is not sent. Counters start when a strict limit is first set,
and a backup restore never resets them.

Voyage always has a total limit. Its first 200 million tokens per account are
free, and the default stops it for good at 90% of that (180 million tokens). A
developer may lower the total or raise it up to 200 million, and may enter tokens
already used on the same account elsewhere. The total cannot be removed.

### Incidents and alert emails

Timeouts, network errors, 5xx responses, and 401, 402, 403 and 404 count as
failures. They come from real requests and from scheduled checks. A 429 shows as
"Rate limited" and opens no incident, because a used-up free quota is normal.
Truncated, refused and invalid replies are logged in Activity only.

Three failures in a row open a provider incident, shown on Overview and on the
provider's page. The next success closes it. While an incident is open, requests
still try that provider.

Every 30 minutes the monitors job calls each configured
provider's free models list or key endpoint. These checks spend no tokens, and
they refresh the model lists the Chains page offers. Each network check is
capped at 10 seconds.

Developers are emailed when a purpose has no working provider left, and once more
when it has one again. Integration health works the same way: three failures in a
row send one email, and recovery sends one more. Settings → Integration health
shows the last scheduled result and its time.

### History and restore

Every save, restore and reset writes a new version. The latest 100 are kept.
Compare shows what changed before anything is restored. A restore needs an unlock
and the typed text `restore version N` or `restore defaults`. A restore is itself
a new version, so it can be undone the same way.

A super admin's restore keeps the current value of everything they may not save:
paid use, provider limits, strict limits, prices, prompt-training permissions, and
Voyage's switch. Developers restore everything. A provider no longer configured
stays in a restored chain but is skipped. **Restore defaults** clears the Main and
purpose chains only. Credentials and everything else stay.

### Retention

The housekeeping job, which also prunes the audit log, keeps request rows for 90
days, daily totals for 2 years, closed incidents for 90 days, and limit-alert
records for 62 days. It keeps the latest 100 saved versions.

## Writing posts with AI

The AI Assistant is in the post editor. It needs `generateAI`; the steps, the
suggestions and Topics also need `editBlog`. Nothing here publishes a post: the
result is always text in the editor or a draft.

**Model.** Pick a model for one post, or leave the choice on the Blog chain. Only
models the Blog chain could use now are offered, and the server checks the choice
again. If the chosen model fails, the chain takes over, and the editor names the
model that wrote the text.

**Short, Medium and Long.** Short writes the whole post in one request. Medium and
Long open the Outline first: add, remove, rename and reorder up to 20 sections, by
dragging, with the buttons or from the keyboard, and give each its own notes. The
Outline is saved with the draft. If somebody else saved it first, both versions are
shown and you choose.

**Sections.** Each section is written in its own request and saved when it is done.
You can stop, close the page and come back: writing continues from the first
section that is not written. A section that failed can be tried again without
losing the others. A result that arrives after you changed the Outline or the
section waits for your answer before it is used. Deleting a post deletes its
Outline and sections too; restoring it from the trash brings them back.

**Post sources.** Select Works, experience, skills, services, repositories,
packages, earlier posts or approved feedback, at most 10. The preview is the exact
text that is sent. If an item changed since the preview, nothing is sent and the
new preview is shown. An item that is no longer public is left out, and you are
told. Text you paste yourself goes to the AI Provider as it is; links in it are
never opened.

**Private Post sources** (developers only): a private repository, a lead, an admin
note, or an unpublished Work or post. Other roles see only "Private source" and
cannot continue that post with AI.

- Only approved fields are used. Source code, file names, commit messages and
  credentials are never read.
- Secrets, emails, phone numbers, links and addresses are removed first. Removal
  works by pattern, so read the preview, edit it if needed, and confirm it.
- The text goes only to Providers known not to train on prompts. If none is
  available, nothing is sent.
- The same limit applies to every AI tool used on that post later: text tools,
  suggestions, SEO and the claims check. A post that is not saved yet has no
  stored sources, so the limit starts with the first save.
- Each use is audited with its kind and id, never its content, and the content is
  not stored. The audit log also leaves out the headings of such a post.
- Before publishing, the check warns where the post may name or link to the
  private source. Text that names it is still saved in the draft, with a warning;
  the check never blocks. Read the post yourself as well.

**Tools for selected text.** Select text in the editor to rewrite, expand, shorten,
correct or change its tone. The suggestion appears beside the original; accepting
it is one undo step. It is not applied when the text changed in the meantime.

**Suggestions.** Titles, links to our own published posts and Works, and
descriptions for images that have none. Each is accepted one by one. Image
descriptions need a Provider that accepts images.

**Check before publishing.** Opening Publish or Schedule looks for possible
secrets, private and admin links, emails and phone numbers other than the site's
own, broken links (20 at most, 5 seconds each), missing image descriptions and
overlap with earlier posts. "Could not check" means the other site refuses
automatic checks. The check only warns. Publishing stays possible, also when the
check itself fails. It uses no AI.

**Claims check.** On request, the AI lists statements that no Post source, pasted
text or link supports. It is a hint, not proof. A private source's content is
never sent again for it. One-click posts do not keep their Post sources, so there
it sees only links.

**Topics** (`/admin/ai/topics`). The Topic queue is the ordered list of subjects
waiting to become drafts, at most 200. "Write now" writes one while the page is
open. The daily schedule is described under
[Schedule the run](#schedule-the-run-upstash-qstash). A topic accepts public Post
sources only. A draft from the queue is marked in the post list and is never
published without a person.

## The chatbot and its Knowledge

**Knowledge** (`/admin/chatbot/knowledge`) is everything the chatbot may use to
answer: page texts, Works, experience, skills, services, repositories, packages,
published posts, approved feedback and active Training entries. Only what is
public can be in it. Leads, conversations, drafts, private repositories and source
code have no way in.

- Most kinds are included on their own; some wait until a person adds them. Use the
  "Used for training" tag on an item's own list, or the Knowledge page. Removing an
  item there does not change or delete the original.
- Saving, publishing, hiding or deleting an original updates its Knowledge in the
  same moment. Scheduled posts, settings and a restored backup reach it with the
  daily check, or with **Refresh now**. On a new installation the Knowledge is empty
  until the first check.
- A part that looks like it holds a password, key or token is blocked and is never
  sent. The page shows the reason.

**Training entries** are questions with the answer you want. An entry that holds
private details, such as an email address or phone number, is refused with "Not
saved. Remove the private detail first." The site's own contact details are
allowed. The audit log keeps no text of an entry.

**How an answer is made.** The question is searched in the Knowledge. The AI gets
the core facts and the parts that match, never the whole Knowledge. The reply
appears sentence by sentence, and each sentence is checked before it is shown. A
reply that names a secret, copies the instructions or links to an unknown host is
replaced by a refusal. The public pages it used are listed under it. If a Provider
stops halfway, the visitor sees that the reply was cut short, and the contact options.

**Search with Voyage** is optional. It finds parts by meaning instead of by words.
It starts blocked: add the Voyage name to `/privacy` first, then a developer allows
it under AI > Providers > Voyage. Text search always runs too, and answers alone
when Voyage is off, slow or at its strict limit.

- Voyage receives public Knowledge and the visitor's question. Text that looks like
  a secret or a personal detail is removed first. This works by pattern: a name
  without an introduction such as "my name is" can be missed.
- Preparing all parts can take several days under a low limit. A text that Voyage
  refuses is skipped. After 10 refusals with nothing saved, the run stops.

**Conversations** show each reply's rating, sources, model and search. Filters find
unanswered and badly rated replies. A browser can continue only the conversations
it started: the signed cookie `sahan_chat_conv` names the newest five. Opening the
site again starts a new conversation. Without `INTERNAL_SIGNING_SECRET`, or with
cookies blocked, the chatbot answers each message without the earlier ones, and
only the first message is stored.

**Limits for visitors.** Each visitor or network address may send 100 messages a
day. Callers with no known address and no cookie share 200 a day. The site-wide
daily limit applies as well.

**Draft answers** (`/admin/chatbot/improvements`) wait for a person. Nothing in them
reaches the chatbot before someone approves them; approving makes a Training entry.

- Start one yourself, or from a lead. A lead's text is never copied into it.
- The weekly job groups unanswered and badly rated questions, removes personal
  details, and drafts answers for at most six groups. It reads the newest 2,000
  replies that were not reviewed. A dismissed group returns only when many more
  people ask the same.
- The AI can write a draft from a contact-form lead when a person asks for it. Only
  Providers known not to train on prompts get the redacted text.
- Both AI uses start off, and stay off until a developer records that the privacy
  wording is live. A restore keeps that record and both switches as they are.

**When the chatbot is quiet.** `/admin/chatbot` says whether it is switched off or
whether no AI Provider can answer for it. These need different fixes.

## Rotate the AI credentials key

`AI_CREDENTIALS_KEY` seals the provider keys saved on Providers. Unlike
`INTERNAL_SIGNING_SECRET`, it is not rotated lightly: once a value is changed,
every saved credential sealed with the old one needs it back. Environment keys
(set in Vercel, not saved on the site) are never affected.

What the page shows: a saved credential that cannot be opened falls back to the
environment's credential and shows an error on Providers and on Overview. A super admin
sees the error and the provider's name only; no key ids, hints or lengths.

The steps, in this order:

1. **Before anything changes**, keep a copy of the current value in a password
   manager. Losing both values makes saved credentials unreadable; they must then
   be entered again.
2. **Set the previous key.** In Vercel, set `AI_CREDENTIALS_KEY_PREVIOUS` to the
   current `AI_CREDENTIALS_KEY` value, and set `AI_CREDENTIALS_KEY` to the new value
   (32 characters or more, as above). Do this for **every environment that shares
   the production database**, including Preview deployments: a deployment that
   holds only the new key cannot open the rows that are not yet resealed, and a
   deployment that holds only the old key cannot open the rows that are.
3. **Redeploy every one of them.** Changing an environment variable does not
   change a running deployment; each needs a new deployment (or a restart of a
   local server) before it reads the value.
4. **Re-encrypt.** Sign in as a developer, unlock with an authenticator app or a
   passkey, open Providers, and choose *Re-encrypt saved credentials*. Every
   saved credential is resealed with the new key in one transaction, and one
   audit row records which providers changed. Running it again is harmless. A
   credential saved at the same moment is left as it is; run Re-encrypt again.
5. **Check the page.** Providers should say that the previous key can be removed,
   and nothing should be listed as unreadable. Overview should show no
   "Saved credentials that cannot be opened" error. A credential listed there
   opens with neither key: enter it again on Providers.
6. **Remove the previous key.** Delete `AI_CREDENTIALS_KEY_PREVIOUS` in Vercel
   for every environment that had it, and redeploy each one.

Do not remove the previous key before step 5 is clean. Re-encrypt refuses to run
without the current key, and a single deployment without the previous key turns
every row it has not resealed into an error for that deployment.

If the old value is lost before step 4, the saved credentials cannot be resealed:
enter them again on Providers, then continue from step 6.

## Vercel environment setup

Set every `.env.example` variable marked `(admin)` in the Vercel project's
Environment Variables, scoped to Production (and Preview if you want a
working admin panel on preview deployments — set `ADMIN_ALLOWED_ORIGINS` to
include the preview domain pattern if so). Scheduled jobs run on Upstash
QStash, not Vercel Cron (see "Schedule the run" below): `vercel.json` has no
`crons`, so nothing runs twice.

If you're behind Vercel, `clientIp()` reads Vercel's own forwarded-IP header
and needs no extra configuration. Behind any other reverse proxy (a
self-hosted deployment), set `TRUSTED_PROXY_HOPS` to how many of your own
proxies append to `X-Forwarded-For`, or every caller is treated as unknown
and the IP allowlist and per-IP rate limits stop being effective (they fail
open on an unknown IP rather than locking everyone out — see the ADR's R22).
`TRUSTED_PROXY_HOPS` is a count, not a flag: `1` for one nginx in front of
the app. `true` is not a number and is ignored, so it trusts nothing. Never
set it on a deployment that is reachable without going through your proxy,
or callers can forge their IP.

### Migrations on deploy

Vercel and Hostinger build straight from a push to `master`, so no workflow
runs between the merge and the deploy. `pnpm build` therefore starts with
`scripts/migrate-on-build.mjs`, which runs `prisma migrate deploy` before
`next build`:

| Where | `MIGRATE_ON_BUILD` | Migrates |
| --- | --- | --- |
| Vercel Production | unset | yes |
| Vercel Preview | unset | no; set `true` in the Preview scope only when previews get their own database branch |
| Hostinger | `true` (set it there) | yes |
| Local, CI | unset | no |
| Anywhere | `false` | no, the escape hatch |

It migrates `DATABASE_URL`, then `BACKUP_DATABASE_URL` when set, each through
a direct (non-pooler) connection. A failed migration fails the build, so the
running deployment keeps serving. When Vercel and Hostinger build at once,
Prisma's advisory lock serializes them: the second waits, retries, and finds
nothing pending.

The migration runs while the previous deployment is still live, so every
migration must work with the code that is already deployed:
expand first (add a nullable column, a new table), ship the code that uses
it, and contract (drop or rename) in a later release. A rename in one step
breaks the live site for the length of the build.

### Upgrade note: `__Host-` cookies

In production the admin session and unlock cookies are named with the
`__Host-` prefix (`__Host-sahan_admin_session`, `__Host-sahan_admin_unlock`),
which the browser only accepts over HTTPS, for the exact host, on `Path=/`.
The first deploy that ships this signs every admin out once, and the unlock
cookie has to be earned again through the unlock link. Nothing else changes;
local development keeps the plain names because it runs on plain HTTP.

## Uptime monitoring

Products and their Monitors live at `/admin/monitoring`. A Monitor checks a
web address (HTTP), a host's TCP port, a DNS record, the latest Vercel
production deploy, or the latest GitHub Actions run. Two failed checks in a
row mark it DOWN and open an Incident; the next passing check closes it. Each
change sends one email to `RESEND_RECIPIENT_EMAILS` and to every active
developer user, each address once.

Checks run every 30 minutes, so an outage email arrives 30 to 60 minutes after
the site goes down. "Run all" checks at once. An enabled Monitor is also checked once when it is
added. A Product's slug is optional: left empty, it is made from the name.

The dashboard shows a card per Product (worst health first), fleet figures and
the latest Incidents, ongoing ones first. Each Product has its own page,
`/admin/monitoring/<id>`, with its Monitors, Incident history (last 50, kept
for 90 days) and settings. Both pages refresh every five minutes while the tab
is visible.

**Live previews.** An HTTP Monitor with an `https://` URL gets a live preview of
that page in an iframe. To allow this, `proxy.ts` adds `https:` to `frame-src`
on `/admin/monitoring` and `/admin/monitoring/*` only. Every other admin page
keeps the short frame list. Every preview is sandboxed: `allow-scripts`, plus
`allow-same-origin` only for other origins. No forms, popups or top
navigation, and no referrer. A preview of this site's own origin loses
same-origin access, so it cannot reach into the admin. Dashboard thumbnails
are also `inert` and lazy-loaded. A site that refuses framing
(`X-Frame-Options` or `frame-ancestors`) shows a blank frame. The browser
does not let the page detect this, so "Open site" is the fallback.

At most 80 Monitors can be enabled at once: a run checks 16 at a time, each up
to 10 seconds, inside a 60-second route. Alert emails of one run are sent
four at a time and share an 8-second budget; one that fails or runs out of
time is logged and does not hold up the others.

- **TCP is a connect test, not a ping.** Serverless hosting cannot send ICMP,
  so a TCP Monitor reports whether the port accepts a connection.
- **Tokens.** `VERCEL_API_TOKEN` and `GITHUB_MONITOR_TOKEN` are read from the
  server environment only. They are never stored in the database or shown in
  the admin. Without them, Vercel and GitHub Actions Monitors report
  "token is not set".
- **Private targets are refused.** HTTP and TCP Monitors resolve the host
  first and refuse loopback, private, link-local and metadata addresses.

### Schedule the run (Upstash QStash)

Almost every `/api/cron/*` route (monitors every 30 minutes, which also publishes due posts;
audit-prune, which also cleans up sessions, sign-in-links, backup, link-health, token-expiry and blog-topics daily from
02:00 UTC; draft-answers on Mondays at 02:40 UTC)
is triggered by an Upstash QStash schedule, by `GET` or `POST`, with
`Authorization: Bearer <CRON_SECRET>` forwarded. QStash only sends the request: the
job runs on Vercel and uses its Active CPU. `blog-publish` and `session-cleanup` have no
schedule: they stay for "Run now" in Settings and for Docker. Schedules sync themselves: with
`QSTASH_TOKEN` set on Vercel (Production), every production build ends by
running `scripts/qstash-schedules.mjs`, which upserts the nine schedules, and the watchdog's, under
fixed ids (`sahan-*`) and deletes any other schedule aimed at this site's
`/api/cron/*` (a hand-made one, or a job dropped from the list). A rotated
`CRON_SECRET` reaches QStash on the next deploy. A sync failure only warns;
the build still ships and the previous schedules keep running. To sync
without deploying: `QSTASH_TOKEN=<token> pnpm qstash:schedules`.

Destination is the first host, among `SITE_URLS`, Vercel's
`VERCEL_PROJECT_PRODUCTION_URL` and the default domains, whose
`/api/cron/monitors` answers 401 itself (live, https, no redirect). It is
chosen once per deploy, so redeploy after a domain change. `QSTASH_URL` picks a regional
endpoint; `QSTASH_SYNC=false` turns the sync off. Free plan fit: 10 of 10
schedules, at most 80 of 1,000 messages a day (118 when every retry is used), plus the
Topic queue's step messages below. The sync
refuses a schedule list that could cost more than 950 messages a day, and a
unit test fails on such a list first.

**Topic queue schedule.** Off by default; someone with `publishBlog` turns it on
under AI > Blog writer. At 02:35 UTC `/api/cron/blog-topics` starts the first
waiting topic, at most one for each UTC day ("Write now" does not count). Each
later step is its own QStash message to `/api/cron/blog-topics/step`, so the
running site needs `QSTASH_TOKEN` and `CRON_SECRET`: usually 6 to 12 messages for
a topic, never more than 31 (124 with every retry). Switching it off stops new
topics; one already being written is finished. When a message is lost, the next
daily run continues that topic instead of starting another, and after 3 days it
is marked failed. A failed topic waits for a person. The result is always a
draft, and people who can publish and manage the queue get one email.

`draft-answers` does nothing until "Draft answers once a week" is switched on in
Chatbot settings, which needs the recorded privacy wording. It then drafts
answers for at most six groups of unanswered or badly rated questions and sends
one email to `RESEND_RECIPIENT_EMAILS` when new drafts are waiting on Improvements.

A run that finds another run in progress answers `200 {"skipped": true}`, so
QStash does not retry it. Old data is pruned by the daily housekeeping cron:
Checks older than 30 days and closed Incidents older than 90 days.

### When the scheduler fails

QStash can be down, over its free limit or suspended. Three other callers then
run the jobs that are late, all through `/api/cron/catch-up`:

| Caller | How often | Needs |
| --- | --- | --- |
| GitHub Actions, `.github/workflows/watchdog.yml` | every hour, at 47 minutes past, started by QStash; also by GitHub at 17 past | the repository secret `CRON_SECRET`, the same value as on Vercel, and `GITHUB_DISPATCH_TOKEN` on Vercel |
| Vercel Cron, `vercel.json` | once a day, 05:00 UTC | nothing: Vercel sends `CRON_SECRET` itself |
| Docker, the `cron` service in `compose.yaml` | every hour | nothing more |

- **Why QStash starts the workflow.** GitHub skips most runs of its own hourly
  schedule (22 of about 140 in the last week of 2026), and the standby database
  needs an hourly report. `GITHUB_DISPATCH_TOKEN` is a fine-grained GitHub token
  for this repository only, with "Actions: Read and write". QStash stores a copy
  and sends it to GitHub. When it expires, GitHub's own schedule goes on alone;
  put a new one on Vercel and redeploy.
- **When the site is down or paused** it cannot send email, so the workflow run
  fails at 00, 06, 12 and 18 UTC and GitHub emails you, if failed-workflow
  emails are on in your GitHub notification settings.
- **Starting jobs from GitHub does not save Vercel's Active CPU.** The job runs on
  Vercel whoever calls it, and a paused project answers 503 to every caller.
- **What counts as late.** Every job records its last good run. The limit for
  each job is `OVERDUE_MS` in `lib/cron/schedule.ts`. A job that is on time is
  not run again, and that check reads Redis only, so it does not wake the
  database.
- **One call runs for 60 seconds at most**, the limit of this Vercel plan. The
  job that waited longest goes first. While late jobs are left the answer says
  `"more": true`, and GitHub Actions and Docker call again, up to eight times.
  The daily Vercel call does not repeat.
- **A job that fails** is tried again when it failed within a few seconds, then
  left until it is late again.
  Developers get an email that names the jobs that stopped or failed.
- **A topic step that QStash refuses** is started directly by the site.
- **Without the GitHub secret** the watchdog does nothing and says so in its
  run. Only the daily Vercel call is left then. Set the repository variable
  `SITE_ORIGIN` when the site moves to another address.
- GitHub turns a schedule off after 60 days without a commit. The Actions page
  shows a button to turn it on again.

### Neon free limits

Neon Free gives each project 100 compute hours and 5 GB of data transfer a
month. When either runs out, Neon stops the database until the next period.
The watchdog reads the usage every hour and the site slows itself down first:

| Level | When | What changes |
| --- | --- | --- |
| normal | under 70%, and on pace to last the period | nothing |
| save | from 70%, or earlier when a third is used and the pace would run out | monitors every 2 hours |
| rest | from 80% | the site works without the database (below) |
| hold | from 95%, fixed | as at rest, and the database is used only a few times a day |

You set the two percentages, and switch each limit on or off, in
**Settings, Database limits**. "Rest" can be 94% at most: the hold at 95%
cannot be changed, because the last 5% is what keeps Neon from stopping the
database.

At **rest** nothing is switched off. Each part works another way:

- **Public pages, media links and paged blog reads** show their last
  good copy from Redis. A page with no copy is read from the database once and
  then kept.
- **Contact, chat contact, privacy and feedback forms** are accepted as usual.
  You get the same emails. The entry is held and appears in the admin when the
  database is next awake (within about two hours; within a day on hold). The link in the email opens
  the lead only after that.
- **The chatbot** answers as usual. The conversation, the daily count and the
  Knowledge are read from sealed copies. It uses the text search; search with
  Voyage waits, because its vectors and its strict limit are in the database.
  A provider with a strict limit is tried last.
- **Ratings, email delivery events, API client use counts and AI activity** are
  held and saved later with their true time.
- **Scheduled jobs** all keep their times. Monitors check every 30 minutes from
  a sealed snapshot and use the database about every two hours, at once when a
  Monitor changes state, and when a post is due.
- **Sign-in and the admin keep working** on the database. Leave a page open for
  as short a time as you can: an open admin tab keeps the database awake.

**Held writes** wait in Redis, sealed with `INTERNAL_SIGNING_SECRET`, in the
order they were made. Each is saved exactly once, by the next job that wakes
the database. One that the database refuses is set aside, developers get an
email, and **Settings, Database limits** shows a button to try it again.
**Before you change `INTERNAL_SIGNING_SECRET`, wait until that screen shows no
waiting writes:** writes sealed with the old secret cannot be opened.

Each part has its own switch under "What keeps working without the database".
A part that is switched off uses the database directly at rest.

At **hold** (95%) nothing is switched off either. The daily jobs still run
(about six times a day, which the last 5% covers for more than a month), and
each one saves the held writes, so an entry reaches the admin within a day. A
scheduled post is published when it is due. Monitors still check every 30
minutes and email a change at once; they record it in the database once a day.
A page or setting that has no copy yet is still read from the database once.
The hold ends with the period, or when you switch that limit off.

When Redis is missing or not answering, every part uses the database directly.
Nothing is refused.

Developers get one email for each level in each period. "Save" goes back to
normal after two days without a new report. "Rest" and "hold" stay until the
period ends.

- **Every day, at every level,** monitors use the database about every two hours
  instead of every 30 minutes, because each wake costs at least five minutes of
  compute. A changed state is still mailed at once.
- **Turn it on.** Add the GitHub Actions secret `NEON_API_KEY` and the variable
  `NEON_PROJECT_ID`, beside `CRON_SECRET`. Never put the Neon key on Vercel.
- **Also set** the autoscaling maximum to 0.25 CU in the Neon console. A larger
  compute uses the hours faster.
- **On a paid plan** set `NEON_BUDGET=off` on Vercel and redeploy. The site then
  ignores the level.
- **Without `CRON_SECRET` in GitHub** no usage is reported, so the site never
  slows down or stops by itself.
- **This is a guard, not a promise.** Admin work and builds still use compute.
  Neon reports usage up to an hour late. If the database does stop, the site
  goes on as at rest; only sign-in and the admin need the database.
- Read replicas are not used: on the free plan they take from the same 100 hours.

Seed the first Products once with `pnpm db:seed-monitoring`. It writes only
while no Product exists.

### Standby database

A second Neon project holds a full copy of the site's schema. The site uses one
database at a time. The other one refuses every write (a trigger on each table),
so the two can never drift apart.

- **Copies.** One full copy a day at 02:45 UTC, and one every six hours while the
  primary is above its first limit. A copy replaces everything in the other
  database.
- **The switch.** When the primary reaches 95% of its Neon limits, the next hourly
  watchdog run closes the primary for writes, copies it, and continues on the
  standby. Saving can fail for a few seconds. Visitors' entries wait in the queue.
- **The way back.** When the primary's new period starts, the same steps run in
  the other direction, so nothing written meanwhile is lost.
- **No switch on a sudden outage.** The last copy can be a day old, and going on
  from it would lose what was saved since. The site then runs from its saved
  copies (above) and mails you.
- **No switch when the standby is full too.** You get an email.
- **See it** in **Backups, Standby database**: the database in use, the age of the
  copy and a running switch.
- **By hand:** `pnpm db:standby status`, `pnpm db:standby copy --yes` or
  `pnpm db:standby switch --yes`, with the production variables set. Both change
  real data.
- **Set it up.** On Vercel set `BACKUP_DATABASE_URL` to the standby project, with
  the same `schema=` as `DATABASE_URL`. In GitHub Actions add the secret
  `NEON_BACKUP_API_KEY` and the variable `NEON_BACKUP_PROJECT_ID`; CI then makes
  its test branches in that project too. Upstash Redis is required: it holds which
  database is in use.
- **Limits.** A copy refuses to run above 150 MB, or when the two databases have
  different migrations; deploy again to migrate both. Keep the schema small
  enough for the copy to finish within 60 seconds.
- **Turn it off** only while the primary is in use: remove `BACKUP_DATABASE_URL`
  and redeploy. While the standby is in use, switch back first, or the newest
  entries stay behind.
- **Neon read replicas are not used.** They spend the same project's compute hours.

### Emails about limits and outages

Active developers get one email for each of these, and one more when a failed
service recovers. `RESEND_RECIPIENT_EMAILS` is used when the database cannot say
who they are.

| What | When |
| --- | --- |
| Database not answering | At once, then once a day |
| Neon limits | At each level and at 95%, for each database |
| Standby database | The site moved to the other database, a copy or switch failed, or it has no room left |
| Neon usage report | None for a day |
| Resend, Brevo, IndexNow | Three failed checks in a row, also while the database is down |
| Redis, media accounts | Three failed checks in a row |
| Brevo's daily emails | At 80% and at the limit |
| Media storage and credits | Near and at an account's limit, once a month |
| AI providers | No provider left for a purpose, or a limit is near |
| Scheduled jobs | A job was missed or failed |

If every email provider is down, no email can arrive. The Settings page still
shows the state.

## Feedback

People who have worked with you submit Feedback at `/feedback`. Nothing is
public until a Developer or Super admin approves it.

- **On submit:** every active Developer and Super admin gets an email. Its
  button is a sign-in link that unlocks the login and lands on that Feedback
  after sign-in. The writer gets a thank-you that says it will be reviewed
  soon. Submissions that score as spam are stored as Rejected and send no
  email.
- **Approve or Reject** at `/admin/feedback` (one at a time or in bulk).
  Approving emails the writer that it is live. Rejecting sends nothing.
  Only Developers and Super admins hold `feedback:approve`; it cannot be
  granted to other roles. Managers can view the list but not moderate.
- **Featured:** only Approved Feedback can be Featured. The home, works and
  about pages show up to 6 Featured in the order set in the "Featured order"
  panel. With one or two, an invitation to write fills the rest of the row;
  with none, the section shows only the invitation. `/feedback` shows Featured
  first, then the rest newest first.
- **Edits:** the message is never editable. You can fix the role line and
  remove or replace the photo.
- **Removal:** every email says "reply to have it removed"; Delete moves it to
  the Trash. Rejected Feedback and its photo are deleted automatically after
  30 days by the daily housekeeping cron.
- **Invites:** `/admin/feedback/invites` makes a link for one person, only for
  roles with `feedback:approve`. The link opens the form with their name filled
  in, works once, and ends after 30 days. It is shown only when it is made;
  "New link" makes another and stops the old one. "Email the link to them"
  sends one email and no reminders. A new invite to the same email revokes that
  person's unused one. Invited Feedback always waits as Pending, whatever its
  spam score. Invites are deleted 30 days after they were used, revoked or
  expired.
- **Limits:** 3 submissions per IP per hour, 60 per hour site-wide, photos
  JPEG/PNG/WebP up to 2 MB (re-encoded to a 256px WebP, metadata stripped).

## Project links and the works list

- **Link checks.** `/api/cron/link-health` runs daily at 02:25 UTC. It checks
  every published project's links, a few at a time, through the same
  SSRF-guarded HTTP check as the Monitors. A link counts as down only when it
  is unreachable or answers 5xx, 404 or 410; a 403 or a bot wall counts as up.
  Results are stored per project in `linkHealth`, and the cache is cleared
  only when a result changed. A down link shows as "unreachable right now"
  instead of a button. If the main website is down and a `mirror` link is up,
  the mirror becomes the main button.
- **Live preview.** The same check records whether each site may be shown
  in an iframe here (no `X-Frame-Options`, and a `frame-ancestors` list that
  names one of this site's domains). Project pages offer a click-to-load,
  sandboxed "Live preview" only for those sites. To enable it for a site you
  control, drop `X-Frame-Options` and send
  `Content-Security-Policy: frame-ancestors 'self' https://sahansachintha.com https://sahansachintha.vercel.app`
  (name exact domains, not `*.vercel.app`, which would let any Vercel site frame it);
  the preview appears after the next daily check.
- **Order.** The works list follows each project's sort order. Change it with
  the up and down arrows at `/admin/works/projects`.
- **Sync from `contents/projects.ts`.** `pnpm db:sync-projects` copies the
  file's projects into the database by slug: it updates existing rows, adds
  new ones, sets the order to the file's order and moves admin-only projects
  after them. New projects are published; existing rows keep their published
  and featured flags. It
  writes to the database in `DATABASE_URL`, so run it deliberately, once per
  content change, after the deploy that adds the matching images.

## API clients and the GitHub feed

`/admin/api-clients` (needs `manageApiClients`) holds the keys your other sites use to read `/api/github/v1`. Create a client, copy its key id and secret into the calling site's server environment, and revoke it when that site no longer needs it. The secret is shown once. "Rotate, keep old 24 h" makes a new one and keeps the old one working for 24 hours, so the calling site keeps working until you deploy it with the new secret; "End overlap now" stops the old one early. "Rotate and revoke old now" makes a new one and stops every older secret at once: use it when a secret has leaked. At most two secrets are ever valid: a second rotation drops the one kept by the first.

**GitHub token expiry.** The site reads its `GITHUB_TOKEN` through GitHub's `github-authentication-token-expiration` response header, so the expiry is never typed in by hand. The page shows the date (and the days left, in amber at 7 or fewer). `/api/cron/token-expiry` runs daily at 02:30 UTC and emails the owner (`RESEND_RECIPIENT_EMAILS`) once each at 7 days, 1 day and on the expiry day. Renewing the token with a new expiry starts a fresh set. A token that never expires sends no header and gets no reminders.

**Media account figures.** The same daily job then measures the panel's media accounts, so they need no schedule of their own: Cloudinary's plan figures, and each bucket's listing added up. No request starts later than 22 seconds into the run; a long listing goes on in the next one. When a service does not answer, the last figures and their time stay.

**Media moves.** Last, the same daily job starts moves that stopped and deletes old copies whose 7 days are over. The work runs in `/api/cron/media-moves/step`, in steps of less than a minute, through QStash. A file that failed for a passing reason, and a move that waits because the database rests, go on through a delayed QStash message. Without QStash the live site calls itself for the next step, and only the waiting is lost: then the open page of the move or the daily job goes on with it.

Each client has its own page (**Usage and history**): its key id, requests
today, in the last 7 days and in the last 30, split into answered, rate
limited and failed, a per-day table, and what was done to the client (created,
secret rotated, overlap ended) from the audit log. Requests are counted per UTC day in
`api_client_usage`; answers are never stored. A request with a wrong signature
is refused before it is tied to a client, so it is not counted.

The same page chooses what the feed shows: a feature position for each repo, which repos to hide, which private repos to show (by name, never with a link), and whether public and private activity appear. Private activity always shows as "a private repository".

Private repos, private activity and the contribution calendar need `GITHUB_TOKEN` in Vercel: a classic token of your GitHub account with `repo` scope. That scope can also write, so keep it secret; the site only reads with it. Without it the feed is public data only. The signing recipe for the calling site is in `docs/headless-api.md`.

**Configure a client.** Each client card has a Configure link. The page holds two forms. Repositories: tick "Give this client its own repository choices" to save choices for that client alone; untick it and the client goes back to following the site's choices, including later changes to them. npm packages: switch packages on for the client, untick any to leave out, and number the featured ones. Both saves are written to the audit log as "Configured", with counts only, never a repository name.

**npm packages on the site.** The "npm packages" section on `/admin/api-clients` sets the Packages block on the about page, directly under the GitHub section. Packages are read from the public npm registry for the `@sahan-sac` scope; no npm token is used or needed. If npm cannot be reached, the last good copy (up to 7 days old) is used: both admin pages still show the package form and the about page keeps its block. Only with no usable copy is the form hidden and the block left out.

## Break-glass for Redis

Rate limits, the maintenance flag, and the IP allowlist are all mirrored
into Upstash Redis (or an in-memory fallback locally) because `proxy.ts` has
no database access. If Redis is down or misconfigured:

- Maintenance mode fails to its safe default: **not** in maintenance. The
  public site stays up; you can't accidentally lock visitors out because
  Redis hiccupped.
- The IP allowlist fails to its safe default: **empty** (no filtering). You
  will not be locked out of `/admin` because Redis is unreachable.
- Rate limits fail per their documented per-bucket mode (ADR section 6.7) —
  most fail open (the action proceeds) rather than blocking real users
  during an outage.

So a Redis outage degrades admin protections rather than causing an outage
of its own. To recover: fix `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`
and redeploy or restart; the app re-reads settings from Redis on the next
request, no manual resync needed. Settings themselves live in Postgres and
are never lost — Redis is a cache the proxy layer reads, not the source of
truth.

## Packages

The reusable parts of the admin CMS are packages under `packages/*`,
published to npm with Changesets (see `.changeset/README.md`). The app
wires them together; none of them touches Prisma or React, and only auth-kit
depends on Next.js.

| Package | What it holds | Stays in the app |
| --- | --- | --- |
| `@sahan-sac/auth-kit` | Sessions, RBAC rules, rate-limit buckets, login unlock | Prisma adapter, route handlers, admin UI |
| `@sahan-sac/ai-core` | AI provider adapters and their registry, the fallback chain, model resolution, image generation, prompt guards, the AI env schema and feature switches | `lib/ai/availability.ts` (the switches bound to `getEnv()`) |
| `@sahan-sac/email-kit` | Email providers with fallback, guards, env schema, health, Brevo diagnostics, the layout and redacted CC copies | `lib/email/index.ts` (env and audit wiring), templates, `lib/email/account-mail.ts` |
| `@sahan-sac/blog-kit` | Post, SEO, draft and cover generation, `generateBlogImage` with its `ImageSink` port, Markdown, charts, slugs, revisions | Post schema, queries, rendering (`sanitizeRich`), seed, `lib/ai/image-sink.ts` |
| `@sahan-sac/chat-kit` | `runChat`, `streamChat`, chat prompts and output filter, Knowledge parts and their search, the attack set, `ChatStore` contract, visitor cookie | `/api/chat` (origin, rate limits, cookies, storage), `lib/chatbot/` (Knowledge table, Voyage search, Draft answers, settings), the widget |
| `@sahan-sac/media-kit` | Storage accounts (Cloudinary, S3, R2) and failover, upload validation, URL and SigV4 signing, delivery transforms, browser upload client | `lib/media/service.ts` (DB rows and audit), `lib/media/storage.ts` (accounts, full marks, usage), `lib/media/files.ts` |

`ai-core`, `blog-kit` and `chat-kit` release together under one version;
`auth-kit`, `email-kit` and `media-kit` are versioned on their own. `chat-kit` never
imports `blog-kit` (blog posts reach the chatbot as a knowledge source), and
`blog-kit` never imports `media-kit` (images go through `ImageSink`).

Feature switches: `ENABLE_BLOG_AI` and `ENABLE_CHATBOT` are read only until
their switches are saved, on Blog writer and on Chatbot settings. Each feature
also needs a provider that can answer for it.

**AI providers.** Each request runs a chain: the first provider answers, and
any failure (quota, timeout, bad key, retired model, malformed output) hands
it to the next. Until a chain is saved in the admin panel, the environment
decides: free providers (Gemini, OpenRouter, NVIDIA, and the others) run by
default, and `AI_PROVIDER_ORDER` (or `AI_PROVIDER_ORDER_BLOG` /
`AI_PROVIDER_ORDER_CHAT`) picks which ones run and in what order. After that the
saved setup wins. Paid providers (OpenAI, Anthropic, Anthropic-2, DeepSeek, xAI,
Perplexity, a custom OpenAI-compatible endpoint, Vertex) join a chain only when a
developer grants paid use on the provider's page or, until a grant is saved,
with `AI_ALLOW_PAID=true` and their key set. The two Claude keys,
`ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY_2`, are separate providers. See
"AI setup" above.

**Settings → Integration health** shows each chain ("AI chain (blog)",
"AI chain (chat)") and every provider's key status. The scheduled checks call
only each provider's free models list or key endpoint, never a prompt. A prompt
that spends tokens runs only when you press **Check** on a row: one short prompt
through that provider, or through the whole chain, showing which provider
answered and which fell through. Checks share the AI tools' rate limit (120 an
hour per user) and are audited as `integration.ai.checked`.

**AI context.** Standing guidance for the models is set on **Blog writer** and on
**Chatbot settings**, not in Settings. Each section holds up to 6,000 characters.
It is added after each prompt's fixed rules, so it can set voice and facts but
cannot switch off a safety rule. Never paste secrets into it. In the blog
assistant, "Instructions and references" adds per-post instructions and pasted
reference text; links in it are not opened. With the chatbot off, the site widget
is not rendered, `/api/chat` answers 503, and `/admin/chatbot` says why.

**Chatbot → Playground** (`manageChatbot`) answers a question with the settings
as typed, before they are saved. It uses the live prompt, search and filter, and
works with the chatbot off. Nothing is stored as a conversation or counts towards
the visitors' daily limit; every question is a paid AI request that counts towards
Provider limits and shows in Activity as `chat-playground`. At most 30 test questions
can be saved; each keeps its last answer. The cost shown is an estimate. Run the whole
attack set there before a release and after a change of model or guidance: every
question must pass. It sends one paid request for each question and asks first.

**Daily limit.** The AI gives visitors at most 500 replies a day (UTC) across the
whole site. Change it on **Chatbot settings**; **AI → Overview** shows today's
count. At the limit, when no provider can answer, or when the count cannot be
read, the widget shows contact options and the AI is not asked. A reply counts
when the AI is asked, even if the provider then fails.

**Conversation deletion.** Developers see "Conversation deletion and privacy" on
**Chatbot settings**. The proposed `/privacy` wording is in
`docs/privacy-update-draft.md`. After the approved wording is published, type the
text shown to record it. That deletes nothing; it only allows weekly drafting and
AI-written lead drafts. A second typed confirmation, which names how many
conversations will go, starts deletion. The daily housekeeping job (`audit-prune`)
then deletes conversations 180 days after their last message, in batches of 200.
Conversations linked to a lead are kept. **Clear the record** stops both AI
uses at once and deletion from its next batch; conversations already deleted do not come back.

## Email providers and delivery tracking

Mail goes out through the first provider that accepts it: **Brevo API**, then
**Resend**, then **Brevo SMTP**. **Settings → Email routing** picks a primary
and secondary provider; `EMAIL_PROVIDER_ORDER` does the same from the
environment, and the setting wins. Providers that are not configured are
skipped. A provider that fails for account reasons (bad key, no credits, rate
limit, unverified sender) hands the message to the next one.

The Brevo API is skipped for the rest of the UTC day after `BREVO_DAILY_LIMIT`
sends (default 300, the free plan), so the daily allowance never bounces
mail. The counter lives in Redis.

**Admin → Emails** (developers) lists every send: masked recipient, subject,
type, the provider that took it, how many fallbacks it needed, and its
status. Open a row for the providers tried and the webhook events. Open
invitations on **Users** show their email status too. History older than 90
days is pruned by the daily housekeeping cron.

### Delivery status webhooks

A send is recorded as **Sent** when a provider accepts it. Everything after
that (delivered, delayed, opened, clicked, bounced, complained, blocked,
unsubscribed) is told to the site by the provider, through a webhook. Without
one, a status stays at Sent. Use the site's own domain, the one that answers
without a redirect, for `<site>`.

**Resend**

1. Resend dashboard → **Webhooks** → **Add Webhook**.
2. Endpoint URL: `https://<site>/api/webhooks/email/resend`.
3. Events: `email.sent`, `email.delivered`, `email.delivery_delayed`,
   `email.bounced`, `email.complained`, `email.opened`, `email.clicked`,
   `email.failed`, `email.suppressed`, `email.scheduled`. Leave out
   `email.received` and the `domain.*` and `contact.*` events.
4. Save, open the webhook, copy its **signing secret** (`whsec_…`) into
   `RESEND_WEBHOOK_SECRET`, and redeploy.
5. Opened and clicked only arrive when tracking is on for the sending domain.
   It is off by default: **Domains** → the domain → **Configuration** →
   *Enable tracking metrics*, which also needs a tracking subdomain added and
   verified.

**Brevo**

1. Make a token: `openssl rand -hex 32`. Put it in `BREVO_WEBHOOK_TOKEN` and
   redeploy first, so the endpoint exists when Brevo tests it.
2. Brevo → **Transactional** → **Settings** → **Webhooks** → add a webhook.
   Choose an **outbound** webhook (Brevo calls the site). Not inbound (that
   parses mail sent to you), and not an automation step.
3. Name: anything, for example `Site delivery status`.
4. Endpoint: `https://<site>/api/webhooks/email/brevo`.
5. Authentication method: **Bearer token** (also shown as *Token*), value the
   token from step 1. Brevo then sends `Authorization: Bearer <token>`, which
   is what the route checks. If only custom headers are offered, add the
   header `Authorization` with the value `Bearer <token>`.
6. Object: **Email**. Event category: **Transactional** (not Marketing).
7. Events: *Sent*, *Delivered*, *Opened*, *First opening*, *Clicked*,
   *Soft bounce*, *Hard bounce*, *Invalid email*, *Deferred*, *Complaint*
   (spam), *Unsubscribed*, *Blocked*, *Error*.
8. Opened and clicked need tracking turned on in Brevo.

One Brevo webhook covers the Brevo API and Brevo SMTP. Mail sent through
Brevo SMTP is matched by its own Message-ID, which Brevo keeps and reports
back. Through the API the same call is
`POST https://api.brevo.com/v3/webhooks` with `type: "transactional"`,
`channel: "email"` and `auth: { "type": "bearer", "token": "<token>" }`.

To check either one: the provider's own "send test" should get HTTP 200 and
`{"received": …}`. 404 means the variable is not set in that deployment, 401
means the secret or token does not match.

Without the secret or token, the route answers 404. Both routes are exempt
from the origin check and maintenance mode because they authenticate the
caller themselves.

**Sender name, recipients and replies** are the same whichever provider
sends. `RESEND_SENDER_NAME` names the Brevo API and SMTP senders too (unless
`BREVO_SENDER_NAME` is set). Contact notifications go to
`RESEND_RECIPIENT_EMAILS` with `RESEND_CC_EMAILS` and `RESEND_BCC_EMAILS`.
Every mail answers to the first `RESEND_RECIPIENT_EMAILS` address
(`lib/email/reply-to.ts`), except the contact notification, which answers to
the person who wrote.

**Providers tried** on a row shows each provider's own error code, with a
line on what to do for the common ones:

- `brevo_ip_not_authorised`: the key is valid, but Brevo's **Authorised IPs**
  restriction (Brevo → Security) blocks this server. A serverless host has no
  fixed address, so turn the restriction off for the API key. Brevo SMTP is
  not affected, which is why mail still arrives through it.
- `brevo_unauthorized`: the key is wrong or revoked (or the same IP block on
  rows recorded before the code above existed).
- `resend_domain_not_verified`, `resend_validation_error`: the sender in
  `RESEND_SENDER_EMAIL` is on a domain that is not verified in Resend.

## Media accounts

A Media account is one place that stores uploads: a Cloudinary cloud, a
Cloudflare R2 bucket, an AWS S3 bucket, or a bucket on another service that
speaks S3. You add them on **Media > Accounts** (`/admin/media/accounts`), as
many as you need, without a deploy.

The accounts in Vercel's environment variables (`CLOUDINARY_*` and
`MEDIA_ACCOUNT_<n>_*`) are the **Environment accounts**. They are the fallback:

- They take new files only while no panel account can: none has passed its
  connection test, all that did are read-only, or their saved credentials cannot
  be opened.
- A panel account that is only full does not bring them back.
- They always keep serving and deleting the files they hold.
- They keep their old limits: up to 10 for each service, tried in slot order.
  `MEDIA_ACCOUNT_<n>_CAP_GB` and `MEDIA_ACCOUNT_<n>_READ_ONLY` still apply.

### Before the first account

1. Set `MEDIA_CREDENTIALS_KEY` in Vercel: 32 or more random characters, and not
   the same value as `AI_CREDENTIALS_KEY`. Keep a copy in a password manager.
   Use the same value in every environment that uses the production database.
   `.env.example` shows how to make one.
2. Redeploy. A running deployment does not read a changed variable.
3. Run `pnpm db:seed` once after the release, for the new permissions.

Without the key, panel accounts cannot be saved, tested or revealed. The
Environment accounts still work.

### Who may do what

| Who | Can |
| --- | --- |
| Super admin | See the accounts and their figures. Add, import, test, limit and remove accounts, order the upload chains, sync site files. Replace the full set of credentials. Never sees a saved credential, not even its last characters. |
| Developer | All of that. Also sees the last 4 characters of each credential, changes one credential at a time, and can reveal one. |
| Others | The Accounts and Upload chain pages answer 404. The library follows their media permissions. |

Every save, test, limit, import, removal and reveal also needs the 30-minute
unlock (see "AI setup > Unlock"). Each one is written to the audit log with the
names of the changed fields, never their values. Neither permission can be
granted to another role.

### Add an account

1. Prepare the bucket or cloud. The steps for each service are below.
2. Open Media > Accounts and choose to add an account.
3. Choose the service. Give the account a name and an id. The id is 1 to 32
   lowercase letters, digits or dashes, and it is fixed once saved, because
   every file stores the id of its account.
4. Fill in the fields of the service and save. The connection test runs by
   itself.

A new account that passes its first test goes to the end of the Main upload
chain.

An id is refused when another account has it, or when files still name it.

### Test an account

The test uploads one very small image, reads it from its public address, checks
that a browser may upload from this site (buckets only) and deletes it. The page
names the first step that failed:

- **write**: a key, the bucket name, the region or the endpoint is wrong, or the
  key may not write.
- **read**: the public address is wrong, or the bucket is not public.
- **browser**: the CORS rule is missing or names another origin.
- **delete**: the key may not delete.

An account that fails is still saved, but it takes no files until it passes.
Changing its settings or credentials runs the test again. Changing only the name
does not. Changing an address asks for every credential again, so a saved
credential is never sent to a new address by itself.

After you add an account, a page that is already open may need a full reload
before it shows files from the new address. If previews from a panel account
stay blocked, press **Clear cache** once.

### Import an Environment account

Import copies an account from the environment into the panel. The copy has the
same id, so its files belong to it at once. Its read-only setting and its cap
are copied too. It is tested like a new account.

Keep the variables in Vercel until you are sure that you will not roll the
release back (`docs/ai/ROLLBACK.md`, section 9). `pnpm assets:upload` also reads
`CLOUDINARY_*` from `.env.local`.

### Limit an account

- **Storage cap.** R2 starts at 10 GB, the free storage of the plan. Other
  services start without one. You can change or clear it. A cleared cap stays
  cleared.
- **Credit cap.** Cloudinary only. The first measurement sets it to the credits
  of the plan, when Cloudinary reports them.

The panel warns from 80% of a cap. From 95% the account counts as full and takes
no new files. Files that are there keep working.

### Read-only

A read-only account serves and deletes its files and takes no new ones. Use it
to retire an account.

### Remove an account

Type the name of the account to confirm. The panel refuses while a file, a file
in the trash or a feedback avatar uses the account, or while a move still needs
it, and shows how many. Move the files away first (see "Move files to another
account"), or delete them and empty the trash. A removed account also leaves every
upload chain. Removing it does not delete anything at the service. If an
Environment account has the same id, that one takes over.

### Upload chains

**Media > Upload chain** (`/admin/media/chain`) sets the order in which panel
accounts are tried.

- The **Main upload chain** is for all files. Images, documents, videos, AI
  images and feedback avatars follow it until they get their own list.
- Until an order is saved, every usable account takes files, oldest first.
- Once an order is saved, an account in no chain takes no files by itself.
- When no account in a type's own list can take a file, the upload is refused.
  The Main upload chain is not used instead.
- The page names the account that takes the next file, and says why the others
  are skipped: read-only, not tested, full, over its cap, or credentials that
  cannot be opened.

When an account is full, too busy, down or refuses its keys, the upload moves to
the next one. An account that answered "full" is skipped for `MEDIA_FULL_TTL_S`
(6 hours by default). A file that the account itself refuses (wrong type, too
big) is not tried elsewhere.

### Move files to another account

Developers and super admins can move files. Starting, pausing, cancelling and
undoing a move need the unlock (authenticator code or passkey).

- **Chosen files.** In Media > Library, press **Select files to move**, tick up to
  200 files, then **Move to account**.
- **A whole account.** On Media > Accounts, press **Empty account**. Files in the
  trash and feedback avatars move too. A panel account becomes read-only at the
  start. An Environment account cannot be made read-only here, so it can still
  take new files.

Before the start the panel shows how many files would move, their size, whether
they fit, and what stays. Site files always stay, because the site's code points
to their addresses.

**Images that leave Cloudinary for a bucket are no longer resized.** Visitors then
download the full size. The panel says how many images this is about.

What happens to each file:

1. It is copied to the new account, and the copy is read back and compared.
2. The file and every saved address of it change together: posts and their
   revisions, page sections, works, feedback, settings, profiles and the trash.
3. The public pages that show it are refreshed.
4. The old copy is deleted after 7 days.

If anything fails before step 2, the file stays as it was and the new copy is
removed.

**Media > Moves** (`/admin/media/moves`) lists the latest moves. The page of a
move shows its progress. You can close it: the move goes on in the background.

- **Pause** and **Resume**. A file that is being copied is finished first.
- **Try failed files again**. Each failed file is listed with its reason.
- **Cancel move**. Files that moved already stay on the new account.
- **Put back** undoes one file while its old copy exists.

A move pauses by itself, with the reason, when the new account cannot take more
files. It waits while the database rests ("Neon free limits") and goes on by
itself.

**Remove an emptied account** after the old copies are deleted, 7 days after its
last file moved. Until then the panel refuses. An old copy that something still
uses is kept a day longer and checked again.

Know this before a large move:

- An editor that was open during a move may still send the old address. It is
  corrected when it is saved.
- A database backup from before a move holds the old addresses. After 7 days those
  copies are gone, so make a new backup after a large move.
- Links to a file on other websites are not changed. They stop working when the
  old copy is deleted.

### Upload files

With more than one account, the upload dialog offers **Automatic** and each
account by name. Automatic follows the chain. A file sent to a chosen account
goes there or stops with the reason. It never goes to another account.

| Kind | Types | Largest file |
| --- | --- | --- |
| Images | JPG, PNG, WebP, AVIF, GIF | 8 MB |
| Documents | PDF | 10 MB |
| Videos | MP4, WebM | 100 MB |

SVG is refused. Audio cannot be uploaded in the panel: the library shows only the
site's own tracks. The plan of the service may set a lower limit. For a bigger
video, compress it first or use a video service.

### The library

**Media > Library** (`/admin/media/library`) shows every file and its account.
Search by text, and filter by account, by kind (images, videos, audio,
documents) and by origin (uploads or site files). The address keeps the filters,
so a filtered list can be shared or reloaded.

**Sync site files** (super admins and developers) adds the site's own photos and
music to the library. See "Site photos on Cloudinary".

Serving, deleting and emptying the trash use the account of the file only.
Nothing searches other accounts for it.

### Figures

**Media** (`/admin/media`) is the overview: files, storage, recent uploads, the
health of each account, unused files and images without alt text.

- **Reported by provider**: what the service itself answered, with the time it was asked. It counts everything in
  that account, also files that did not come from this site.
- **Recorded here**: the sizes of the files this panel knows, added up. Files in
  the trash and feedback avatars are not counted.

The two can differ. The cap uses the larger one. A figure that a service does
not give shows as not available, never as 0.

| Service | Figures |
| --- | --- |
| Cloudinary | Storage, bandwidth, transformations, files and credits, as far as the plan reports them. Without credits, a credit cap cannot work. |
| R2 | Storage and number of files, by listing the bucket. With an analytics token also storage and operations of the whole Cloudflare account this month. These are not billing figures. Operations near the free limit show a warning only. They do not stop uploads. |
| S3 and others | Storage and number of files, by listing the bucket. |

The figures are measured once a day and with **Measure now**. A long bucket
listing goes on in the next run. When a service does not answer, the last
figures and their time stay. Environment accounts are not measured until you
import them.

## Set up a storage service

These steps follow each service's own documentation, read on 2026-12-26. Names
in their dashboards change.

### The CORS rule for buckets

Browsers upload straight to the bucket, so the bucket must allow `PUT` from the
site. Cloudinary needs no rule. Use the exact origin of the site: `https://`, no
path and no slash at the end. Add one line for each other address you use the
admin from.

```json
[
  {
    "AllowedOrigins": ["https://your-site.example"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3600
  }
]
```

### Cloudinary

1. The cloud name is on the Dashboard, under **Product Environment**.
2. The API key and API secret are in **Settings > API Keys**. Cloudinary may
   email a code before it shows the secret.
3. In the form, enter the three values, or one address in the form
   `cloudinary://key:secret@cloud`.

### Cloudflare R2

1. Create a bucket.
2. **Access key.** R2 object storage > Overview > Account Details > **Manage**
   next to API Tokens > **Create Account API token**. Choose **Object Read &
   Write** and only this bucket. Copy the Access Key ID and the Secret Access
   Key. The secret is shown once.
3. **Account ID.** Workers & Pages > Account Details.
4. **Public address.** Open the bucket > Settings > Custom Domains > **Add**, and
   connect a domain that is in the same Cloudflare account. For tests only, you
   can enable the Public Development URL there instead: Cloudflare limits how
   fast it answers.
5. **CORS.** Open the bucket > Settings > CORS Policy > **Add CORS policy** >
   JSON, paste the rule above and save.
6. **Analytics token (optional).** It adds the storage and operations of the
   whole Cloudflare account. Account API tokens > **Create Token** > Custom token
   > **Get started**. Permission: **Account > Account Analytics > Read**, and
   nothing else. It is shown once.

A bucket with a jurisdiction (such as EU) uses another endpoint. The R2 form does
not support it.

### AWS S3

1. Create a bucket. Leave dots out of its name: the certificate of the bucket's
   address does not cover them.
2. **Public reading.** Everybody on the internet can then read every file, so use
   a bucket for media only. Bucket > Permissions > **Block public access (bucket
   settings)** > Edit, and clear "Block all public access". A setting for the
   whole AWS account can still block it. Then set the bucket policy:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": "*",
         "Action": "s3:GetObject",
         "Resource": "arn:aws:s3:::your-bucket/*"
       }
     ]
   }
   ```

3. **CORS.** Bucket > Permissions > **Cross-origin resource sharing (CORS)** >
   Edit, paste the rule above and save.
4. **Access key.** Use an IAM user, never the root user. Give it this policy:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::your-bucket" },
       {
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::your-bucket/*"
       }
     ]
   }
   ```

   Then IAM > Users > the user > Security credentials > **Create access key** >
   Other. The secret is shown once.
5. In the form, leave the endpoint empty. The public address is
   `https://your-bucket.s3.<region>.amazonaws.com`, or your own domain in front
   of the bucket.

### Other S3 services

Choose S3 and fill in the **Endpoint**.

**Neon Object Storage**

1. Console > project > branch > Object storage > **Create bucket**. Choose
   **Public**. It cannot be changed later.
2. Project settings > Credentials > **Create credential**, with the scopes
   `storage:read` and `storage:write`. The secret is shown once.
3. **Connect > Storage** shows the endpoint, the region and the key ID.
4. The public address is `<endpoint>/<bucket>`.
5. **CORS.** Buckets made with Neon's own tools start with a rule that allows all
   origins. A bucket made through the S3 API has none: add one with
   `PutBucketCors`.

**Supabase Storage**

1. Storage > **New bucket**. The bucket must be public.
2. Enable the S3 connection in the Storage settings, copy the endpoint and the
   region from there, and create an access key. Such a key opens every bucket of
   the project and ignores its row-level security rules.
3. The public address is
   `https://<project>.supabase.co/storage/v1/object/public/<bucket>`.
4. Supabase does not support CORS rules through its S3 API. The browser step of
   the connection test shows whether uploads work.

## Rotate the media credentials key

`MEDIA_CREDENTIALS_KEY` seals the credentials of panel accounts. The Environment
accounts do not use it.

1. Keep a copy of the current value in a password manager.
2. In Vercel, set `MEDIA_CREDENTIALS_KEY_PREVIOUS` to the current value and
   `MEDIA_CREDENTIALS_KEY` to a new one (32 or more random characters). Do this
   in **every environment that uses the production database**.
3. Redeploy every one of them.
4. A developer unlocks and presses **Re-encrypt** on Media > Accounts.
5. Check that no account shows credentials that cannot be opened. Then remove
   `MEDIA_CREDENTIALS_KEY_PREVIOUS` and redeploy.

**When the key is lost,** the saved credentials cannot be opened again. Files keep
showing, because their public addresses need no key. The accounts take no new
files, and deleting, testing and measuring fail. While no panel account can be
opened, the Environment accounts take new files. Set a new key, redeploy, and
enter the credentials of each account again.

The reasons behind the design: `docs/ai/DECISIONS.md`, "Media accounts", and
`docs/plan/media-multi-provider.md` for the Environment accounts.

## Site photos on Cloudinary

The site's own photos and its music are only on Cloudinary, under `site/`. They
are not in the repo. The code still names a photo by a short path, such as
`/works/meto.webp`, and `lib/image-loader.mjs` turns it into the address.

To add a photo:

1. Put the file in `public/works`, `public/me` or `public/mascots`, and music in
   `public/aud`.
2. Run `pnpm assets:upload`. It needs `CLOUDINARY_*` or `CLOUDINARY_URL` in
   `.env.local`. It uploads each file, compares it with the original, makes every
   size, adds a preview line to `lib/works/previews.json` and removes the local
   file. When any step fails, all local files stay.
3. Use the short path in the content, and commit `lib/works/previews.json`.
4. In Media > Library, press **Sync site files** (super admins and developers).
   It lists the `site/` folder on Cloudinary and adds what is missing. It is
   safe to repeat, and it never removes a row. It needs a Media account whose
   cloud is `SITE_CLOUD`.

Good to know:

- **Site files cannot be deleted in the admin panel.** Their title, alt text and
  tags can be edited; that changes the library only, not the site.
- **To change a photo, give it a new name.** Browsers keep a photo under its
  address for a month, so the script refuses a name that is already used.
- **Never delete the `site/` folder on Cloudinary**, and keep the account. There
  is no second copy on the site. When Cloudinary does not answer, visitors see
  the blurred preview. The originals are in git history, before portfolio 2.4.0.
- Old addresses (`/works/<name>.webp`, `/me/sahan-card.jpg`, `/aud/cts.mp3`)
  redirect to Cloudinary (`next.config.ts`).
- To move to another account, change `SITE_CLOUD` in `lib/image-loader.mjs` and
  upload the originals there.
- Icons, share images and fonts stay in `public/`. A unit test fails when a photo
  or a track is left there.

`components/site/Photo.tsx` shows every photo: a grey box, then a blurred
preview, then the photo.

## Verify everything is configured

- `pnpm exec tsx scripts/check-env-example.mts` — `.env.example` matches
  `lib/env.ts`.
- `/admin/settings` → integration health panel — reports database, Redis,
  Resend, Brevo and each media storage account as configured/reachable (plus
  a "Media settings" row naming any misconfigured slot), and the AI providers
  and chains as configured (press Check for reachability),
  never printing a secret or a fragment of one.
- `/admin` dashboard → security status widget — shows MFA state and whether
  any account still has a temporary password.

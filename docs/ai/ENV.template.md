# Environment variables (plain-English map)

Purpose: explain every env variable the app reads, what it does, where to get it, and how to rotate it. Names only. Never paste real values into this repo.

Last updated: 2026-12-26

Sources: `lib/env.ts` (Zod schema), `lib/env-rules.ts` (production rules), `.env.example` (names and comments), `docs/admin.md` (rotation), `docs/backups.md`, `docs/deploy-docker.md`, and `grep -rhoE "process\.env\.[A-Z0-9_]+"` over app, lib, proxy.ts, scripts, packages. Package schemas (`packages/*/src/env.ts`) were not read line by line. Their defaults below come from `.env.example` comments.

## Production rules (`lib/env-rules.ts`)

- Checks run only when `NODE_ENV=production`, not during `next build`, and `DATABASE_URL` is set.
- Required: `AUTH_SECRET` and `INTERNAL_SIGNING_SECRET`, each at least 32 characters. Missing or short = server refuses to start.
- If set, these must meet a minimum length or startup fails: `ADMIN_LOGIN_UNLOCK_SECRET` (12), `MAINTENANCE_BYPASS_SECRET` (12), `MEDIA_SIGNING_SECRET` (32), `CRON_SECRET` (32).
- `EMAIL_PROVIDER=capture` is refused in production.
- Errors name variables only. Values are never printed.
- Development only: short secrets print a warning, nothing stops.
- Every variable is optional in the Zod schema. The site builds and runs with none set. The admin needs `DATABASE_URL` plus the secrets marked below.

## Auth and admin

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| AUTH_SECRET | Yes, 32+ chars | Signs sessions, unlock and bypass cookies, invite and reset links | Generate random locally | Signs everyone out, kills links. Rotate only if leaked |
| INTERNAL_SIGNING_SECRET | Yes, 32+ chars | Internal HMACs (contact form IP hash) | Generate random locally | Low stakes, rotate any time |
| ADMIN_EMAIL, ADMIN_NAME | Seed only | Owner account created by the seed | You choose | Change in the admin account page |
| ADMIN_PASSWORD | Seed only | Temporary owner password | You choose | Change at /admin/account at once, then remove from env |
| ADMIN_LOGIN_UNLOCK_SECRET | No (12+ if set) | Hides /admin behind an emailed link or break-glass form | Generate random | Ends sign-in links and unlock cookie. Unset = gate off |
| ADMIN_UNLOCK_PATH | No (8-120 chars) | Path of the break-glass unlock form, e.g. /k/<random> | You choose | Pick a new path, update env |
| ADMIN_SIGN_IN_LINK_DAYS | No, default 14 (1-90) | How long a /s/ sign-in link works | n/a | n/a |
| ADMIN_ALLOWED_ORIGINS | No | Extra origins allowed to make admin requests (list) | Your domains | Edit list |
| ADMIN_PRESENTATION_MODE | No | Developer masking; only exact "true" turns it on | n/a | n/a |
| MAINTENANCE_BYPASS_SECRET | No (12+ if set) | Lets ?bypass-secret= through maintenance mode | Generate random | Signs out bypass cookie holders |

## Turnstile (Cloudflare bot check)

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| TURNSTILE_SECRET | Recommended | Server check for contact form, admin sign-in and reset. Unset: contact API fails closed, admin skips check | Cloudflare dashboard > Turnstile > widget > Settings | Rotate in Cloudflare, then Vercel. Both must match or submissions fail |
| TURNSTILE_HOSTNAMES | No | Hostnames the widget may run on (list). Default: site origins | Your domains | Edit list. Never localhost in prod |
| NEXT_PUBLIC_TURNSTILE_SITE_KEY | Yes if Turnstile used | Public widget key sent to browser. Not secret | Same Turnstile widget | Rotate with widget |

## Database (Neon, schema `sahan`)

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| DATABASE_URL | Yes for admin | Pooled Postgres URL. Its presence turns on production checks | Neon project connection string (pooled) | Reset DB password in Neon, update env, redeploy |
| DIRECT_DATABASE_URL | No | Non-pooled URL for Prisma CLI | Neon direct connection | Same as above |
| MIGRATE_ON_BUILD | No | Controls running migrations at build. Read the .env.example comment first | n/a | n/a |
| BACKUP_DATABASE_URL, BACKUP_DIRECT_DATABASE_URL | No | Standby database: same migrations, a daily copy, in use while the primary is at its Neon limits | Second Neon database | As DATABASE_URL |
| NEON_API_KEY, NEON_PROJECT_ID, NEON_BRANCH_ID | No. Local scripts and GitHub Actions only, never Vercel | Neon API for scripts, the CI e2e job and the usage report of the watchdog | Neon console, project-scoped key | Revoke key in Neon, create new one |
| NEON_BUDGET | No | `off` on a paid Neon plan: the site ignores the free-plan guard (limits are set in Settings, Database limits) | You choose | Edit value and redeploy |
| NEON_WS_PROXY | No | Read directly by code (Neon driver setting; exact effect not verified here) | Your setup | Edit value |

## Redis and QStash (Upstash)

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN | Recommended for several instances | Shared rate limits and state. Every key starts with `sahan:`, with no part for the environment, so give previews their own database, or they share production's limits, caches, IP allow list and maintenance switch. Used when both valid and REDIS_ENABLED is not false | Upstash console, Redis database, REST API | Regenerate REST token, update env |
| REDIS_ENABLED | No | Unset: use Redis if both above valid. false/0/off: always in-memory | n/a | n/a |
| QSTASH_TOKEN | No (needed to sync cron schedules) | Lets Vercel build sync /api/cron/* schedules | Upstash console > QStash | Regenerate token |
| GITHUB_DISPATCH_TOKEN | No | Lets QStash start the hourly watchdog workflow. Fine-grained, this repository only, Actions read and write | GitHub > Settings > Developer settings | Create a new one, update Vercel, redeploy, delete the old one |
| QSTASH_URL | No | Regional QStash endpoint shown with token | Upstash console | n/a |
| QSTASH_SYNC | No | true forces schedule sync on any build; false disables | n/a | n/a |

## Cron

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| CRON_SECRET | Yes if any cron runs, 32+ chars | Bearer token QStash, Vercel Cron and the GitHub watchdog send to /api/cron/*. Missing = cron fails closed | Generate random; the GitHub Actions secret of the same name must match | Change in Vercel and GitHub together, then redeploy (that updates QStash) |
| AUDIT_RETENTION_DAYS | No, default 365 | Days the audit-prune cron keeps audit rows | n/a | n/a |

## Email (Brevo primary, Resend secondary, SMTP last)

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| EMAIL_PROVIDER | No, default auto | Pick provider. "capture" refused in prod | n/a | n/a |
| EMAIL_PROVIDER_ORDER | No | Order of providers that are configured | n/a | n/a |
| BREVO_API_KEY | Yes if Brevo sends | Brevo transactional API key (primary) | Brevo dashboard, API keys | New key in Brevo, update env |
| BREVO_SENDER_EMAIL, BREVO_SENDER_NAME | Yes with Brevo | Verified sender address and display name | Brevo senders | Edit |
| BREVO_DAILY_LIMIT | No, default 300 | Sends per UTC day before the Brevo API is skipped for the next provider. 0 turns the check off | n/a | n/a |
| BREVO_WEBHOOK_TOKEN | Only for delivery status | Bearer token Brevo sends to /api/webhooks/email/brevo | Make it: openssl rand -hex 32 | Set same value in Brevo and env |
| RESEND_API_KEY | Only if Resend used | Resend sending key | Resend dashboard, API keys | Create new key, delete old |
| RESEND_SENDER_EMAIL, RESEND_SENDER_NAME | With Resend | Sender address and name | Resend domains | Edit |
| RESEND_WEBHOOK_SECRET | Only for delivery status | Verifies Resend webhook signatures (whsec_...) | Resend Webhooks > endpoint | Roll secret in Resend, update env |
| RESEND_RECIPIENT_EMAILS | Recommended | Owner inboxes for contact notices. First address is Reply-To of mail without its own | You choose | Edit list |
| RESEND_CC_EMAILS, RESEND_BCC_EMAILS | No | CC and BCC for those notices | You choose | Edit list |
| EMAIL_HOST, EMAIL_PORT, EMAIL_USE_TLS, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD | No, last resort | SMTP fallback (Brevo SMTP) | Brevo SMTP settings | Rotate SMTP key in Brevo |
| DEFAULT_FROM_EMAIL, EMAIL_SENDER_USER | No | Fallback from address for SMTP and Brevo | You choose | Edit |
| EMAIL_BREVO_API_KEY | No | Brevo key for diagnostics only. Falls back to BREVO_API_KEY | Brevo | As BREVO_API_KEY |
| EMAIL_CC | No | Email-kit CC list | You choose | Edit |

## Media (Cloudinary, S3, R2)

Media accounts are added in the admin panel (Media > Accounts). `CLOUDINARY_*` and `MEDIA_ACCOUNT_<n>_*` are the fallback, the Environment accounts: they take new files only while no panel account can, and always serve and delete the files they hold.

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, CLOUDINARY_URL | Yes, until a panel account has passed its test | Fallback: the first Environment account (id `cloudinary`). `pnpm assets:upload` also uses it, from `.env.local` | Cloudinary dashboard, API environment variable | Regenerate secret. CLOUDINARY_URL must match |
| MEDIA_CREDENTIALS_KEY | Yes before saving media accounts on the site | Seals media account credentials saved in the admin panel (AES-256-GCM). 32 or more random characters, not the same value as AI_CREDENTIALS_KEY. Unset or short: saving is off, environment accounts still work. Shared by every environment that uses the production database. Lose it and the saved credentials cannot be opened: files still show, but those accounts take no new files and cannot delete until their credentials are entered again | Generate random (see .env.example); keep a copy in a password manager | Move the old value to MEDIA_CREDENTIALS_KEY_PREVIOUS, set the new one, redeploy every environment, press Re-encrypt. Steps: `docs/admin.md`, "Rotate the media credentials key" |
| MEDIA_CREDENTIALS_KEY_PREVIOUS | No, only while rotating | The key before the last change, tried second. Same length rule | Previous value of MEDIA_CREDENTIALS_KEY | Remove after Re-encrypt |
| MEDIA_ACCOUNT_<n>_* (n = 1-10) | No | Fallback: more Environment accounts (Cloudinary, S3 or R2): ID, PROVIDER, keys, BUCKET, PUBLIC_URL, CAP_GB, READ_ONLY | Each provider console | Per provider |
| MEDIA_SIGNING_SECRET | No (32+ if set) | Signs /media/* URLs | Generate random | Breaks externally saved media links |
| MEDIA_FULL_TTL_S | No | Read directly by code: seconds an account that answered "full" is skipped | Default 21600 (6 hours) | Edit |

## AI providers

Free by default. Text runs as a chain; the first provider that answers wins. Paid providers run only if `AI_ALLOW_PAID` is true and their key is set, until a developer grants paid use in the admin panel (then the saved setting wins). Rotate every key at its provider, then update env.

| NAME | Required in prod? | What it does | Where to get |
|---|---|---|---|
| AI_CREDENTIALS_KEY | Yes before saving provider keys on the site | Seals keys saved on Providers (AES-256-GCM). At least 32 characters. Unset or short: saving is off, environment keys still work. Shared by every environment that uses the production database. Lose it and saved keys must be entered again | Generate random (see .env.example); keep a copy in a password manager |
| AI_CREDENTIALS_KEY_PREVIOUS | No, only while rotating | The key before the last change, tried second so rows not yet re-encrypted still open. Same length rule. Remove after Re-encrypt (docs/admin.md) | Previous value of AI_CREDENTIALS_KEY |
| AI_ALLOW_PAID | No, default off | Lets paid providers run until a developer grants paid use for a provider in the admin panel | n/a |
| ENABLE_BLOG_AI | No, default off | Deprecated. Read only until the Blog writer switch is saved; then the saved switch decides | n/a |
| ENABLE_CHATBOT | No, default on | Deprecated. Read only until the Chatbot settings switch is saved; then the saved switch decides. false = widget hidden, /api/chat returns 503 | n/a |
| AI_PROVIDER_ORDER, _BLOG, _CHAT | No | Override provider chain until a chain is saved in the admin panel for that purpose | n/a |
| VOYAGE_API_KEY | Optional | Voyage search embeddings. Stored and checked in release 1 only; never a chat or blog provider. Starts blocked until a developer allows it on Providers. Without it nothing changes | Voyage AI dashboard |
| GEMINI_API_KEY | Optional, free | Gemini text and image | Google AI key page (not named in repo) |
| OPENROUTER_API_KEY, OPENROUTER_API_KEY_2, OPENROUTER_ALLOW_PAID_MODELS | Optional, free | OpenRouter text, two keys | openrouter.ai dashboard |
| NVIDIA_API_KEY | Optional, free | NVIDIA text and FLUX images | NVIDIA API catalog |
| GROQ_API_KEY | Optional, free | Groq text | console.groq.com |
| MISTRAL_API_KEY | Paid, optional | Mistral text. Needs paid use: its Free mode has no API use. May train on prompts unless opted out; chatbot skips it unless AI_PROVIDER_ORDER_CHAT lists it | Mistral console |
| CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_API_TOKEN | Optional, free tier | Workers AI text. Token scope: Workers AI read | Cloudflare dashboard |
| OMNIROUTE_BASE_URL, OMNIROUTE_API_KEY, OMNIROUTE_ALLOW_PAID | Optional | OmniRoute gateway. Free routes only unless paid allowed | Your OmniRoute instance |
| OPENAI_API_KEY, OPENAI_BASE_URL | Paid, optional | OpenAI text | OpenAI API keys page |
| ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL | Paid, optional | Anthropic text (provider `anthropic`). ANTHROPIC_BASE_URL applies to this key only | Anthropic console |
| ANTHROPIC_API_KEY_2 | Paid, optional | Second Claude key (provider `anthropic-2`), always https://api.anthropic.com. Keys of one organization share rate limits. Subscription tokens (sk-ant-oat...) are refused for both keys | Anthropic console |
| DEEPSEEK_API_KEY, XAI_API_KEY, PERPLEXITY_API_KEY | Paid, optional | Other paid text providers | Each provider console |
| AI_CUSTOM_BASE_URL, _API_KEY, _MODEL, _NAME, _FREE | Optional | Any OpenAI-style endpoint | Your endpoint |
| GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY, GOOGLE_CLOUD_PROJECT, GOOGLE_TOKEN_URI | Paid, optional | Vertex service account (text and images) | Google Cloud service account JSON |
| *_MODEL, BLOG_*_MODEL, CHAT_*_MODEL, IMAGE_*_MODEL, IMAGEN_MODEL | No | Model name overrides. IMAGEN_MODEL is an older name for IMAGE_VERTEX_MODEL | Provider model list |

## Backups (`lib/backup`, `docs/backups.md`)

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET | Off until set | Backup-only S3-compatible bucket (Neon Object Storage, R2, S3) | Provider console | Per provider |
| BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY | Yes once backups on | Key that can list, read, write, delete in that bucket only | Provider console | Create new key, update env, delete old |
| BACKUP_S3_REGION, BACKUP_S3_PREFIX | No | Region (e.g. us-east-1) and key prefix (e.g. db) | Provider | Edit |
| BACKUP_ENCRYPTION_KEY | Yes once backups on | AES-256-GCM key, 32 bytes base64 (openssl rand -base64 32). Keep a copy outside bucket and deployment | Generate | Set new key here, move old to _PREVIOUS |
| BACKUP_ENCRYPTION_KEY_PREVIOUS | No | Older keys (comma list) to restore older backups | n/a | Remove when old backups aged out |
| BACKUP_RETENTION_DAILY, _WEEKLY, _MONTHLY | No | Keep counts. Defaults 14, 8, 6 | n/a | n/a |
| BACKUP_EXCLUDE_TABLES | No | Tables to skip (list) | n/a | n/a |

## Monitoring and GitHub

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| VERCEL_API_TOKEN | Only for VERCEL monitors | Read access to project deployments. Server only | Vercel account tokens | Revoke, create new |
| GITHUB_MONITOR_TOKEN | Only for GITHUB_ACTIONS monitors | actions:read on monitored repos. Server only | GitHub token settings | Regenerate |
| GITHUB_TOKEN | No | Read-only GitHub feed and stats. Classic repo scope also allows writes, so keep it secret | GitHub token settings | Regenerate, update env |
| CLAUDE_CODE_OAUTH_TOKEN | Not an app variable | GitHub Actions repo secret only, for Claude workflows. App never reads it | GitHub repo secrets | Per GitHub |

## Site, proxy, SEO, misc

| NAME | Required in prod? | What it does | Where to get | Rotate |
|---|---|---|---|---|
| SITE_URLS | Recommended | Ordered site domains for email links. First that answers /api/health is used | Your domains | Edit list |
| SITE_URL | Deprecated | Read as one-item list after SITE_URLS | n/a | Remove when SITE_URLS set |
| TRUSTED_PROXY_HOPS | Off-Vercel only | Reverse proxies appending X-Forwarded-For (1 for one nginx) | Your server setup | Edit when topology changes |
| INDEXNOW_KEY | Optional | IndexNow ping key. Must match the key file served by the site | Generate | Change key file and env together |
| BING_API_KEY | Optional | Bing Webmaster diagnostics only | Bing Webmaster Tools | Regenerate |
| ANALYTICS_TIME_ZONE | No, default UTC | IANA zone for analytics day buckets (e.g. Asia/Colombo) | n/a | n/a |
| NEXT_DEPLOYMENT_ID, NEXT_OUTPUT | No | Next.js deployment id (skew protection on multi-instance hosts) and output mode (see .env.example comments) | n/a | n/a |
| AUTH_DEBUG, AUTH_TRUST_HOST | No | Read directly by code (Auth.js settings; exact effect not verified here). Do not enable AUTH_DEBUG in prod | n/a | n/a |
| NODE_ENV, VERCEL, VERCEL_ENV, VERCEL_URL, VERCEL_BRANCH_URL | Set by host | Platform-provided, read by code | Vercel or Node runtime | n/a |
| SOURCE_URL, TARGET_URL, SCHEMAS | Script only | Read at run time by scripts/pg-upgrade-check.ts | You choose | n/a |
| OPENAI_API_KEY, RESEND_API_KEY, EMAIL_BREVO_API_KEY | See sections | Also read directly from process.env in code paths | See sections | See sections |

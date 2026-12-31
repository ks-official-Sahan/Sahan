# Database backups

Sahan backs up its own schema (`sahan`, from `DATABASE_URL`) to an
S3-compatible bucket kept only for backups. Code: `lib/backup/`.

## What a backup is

- One consistent snapshot: every table is read inside a single read-only
  `REPEATABLE READ` transaction, so a change that touches two tables is in
  both or in neither.
- One object per table, `<prefix>/<id>/<table>.ndjson.gz.enc`: one
  `row_to_json()` line per row, gzipped, then sealed with AES-256-GCM. The
  seal binds each object to its backup and table, so an object that is
  changed, renamed or copied into another backup fails to open.
- `manifest.json`, written last: table names, column types, row counts and a
  SHA-256 per table. A backup without a manifest never finished; it is
  ignored and removed after a day.
- Left out on purpose: `user_sessions`, `mfa_challenges` and `auth_tokens`
  (expired or single-use by the time anyone restores), and `ai_requests` (the
  AI request log; its daily totals in `ai_usage_daily` are kept). A restore
  leaves the live log as it is. Add more with `BACKUP_EXCLUDE_TABLES`.

The [standby database](admin.md#standby-database) is not a backup: it follows
every change within a day, also a wrong delete. Backups keep the older states.
A backup and a restore use the database in use at that moment, and a restore
reaches the other one with the next copy.

## When it runs

- Every night at 02:20 UTC (QStash schedule in `scripts/qstash-schedules.mjs`, `/api/cron/backup`, guarded by
  `CRON_SECRET`).
- On demand: Admin > Backups > Back up now (needs the `manageSettings`
  permission; audited as `backup.created` or `backup.failed`), or
  `pnpm db:backup run`.
- One run at a time (a Redis lock, freed automatically after 6 minutes).

Retention keeps the newest `BACKUP_RETENTION_DAILY` (14), plus the newest
backup of each of the last `BACKUP_RETENTION_WEEKLY` (8) ISO weeks and
`BACKUP_RETENTION_MONTHLY` (6) months. The newest backup is never deleted.

## Setup

Create a bucket used for nothing else (for example `sahan-backups` in Neon
Object Storage), with a key that can list, read, write and delete in it.

```
BACKUP_S3_ENDPOINT=https://<endpoint>          # no bucket in it
BACKUP_S3_BUCKET=sahan-backups
BACKUP_S3_ACCESS_KEY_ID=...
BACKUP_S3_SECRET_ACCESS_KEY=...
BACKUP_S3_REGION=us-east-1                     # optional
BACKUP_S3_PREFIX=db                            # optional
BACKUP_ENCRYPTION_KEY=...                      # openssl rand -base64 32
```

Store `BACKUP_ENCRYPTION_KEY` somewhere other than the bucket and the
deployment too (a password manager). Without it no backup can be read.

**Rotating the key:** set the new key as `BACKUP_ENCRYPTION_KEY` and move the
old one into `BACKUP_ENCRYPTION_KEY_PREVIOUS` (comma-separated) until every
backup made with it has aged out.

## Restoring

### From the admin panel

Admin > Backups > open a backup. The page shows when it was made, what
started it, its size and key, and the rows in each table. **Verify** downloads
it and checks every seal, checksum and row count without writing anything
(needs `manageBackups`).

**Restore** needs `restoreBackups`, which only developers and super admins
hold (never seeded to an editable role). It runs in four steps, each its own
request so each fits the 60 s these routes allow themselves:

1. **Verify.** The whole backup is downloaded and checked, then compared with
   the live database: rows in the backup against rows now, per part, and any
   backed-up column the live schema no longer has. Nothing is written.
2. **Choose.** Pick which parts to replace (site settings, page content,
   work, blog, media, leads, email log, chatbot, feedback, trash, AI setup, API
   clients, webhooks, monitoring). Everything starts ticked except API
   clients (restoring them brings back keys revoked since the backup) and
   tables with no named part. A part that
   another part's rows depend on through a foreign key comes along
   automatically and says why, because replacing the parent table would
   cascade-delete it anyway. Unticked parts keep their current rows.
3. **Confirm.** A summary shows what is replaced and what is kept. Type the
   backup's date (`YYYY-MM-DD`); the server checks the chosen parts against
   the live foreign keys again and emails a step-up code bound to this
   backup and these parts. Entering the code turns maintenance mode on, then
   takes a **pre-restore** safety backup of the current data, so nothing
   written in between is lost. If that fails, maintenance goes back and
   nothing changes.
4. **Restore.** The chosen parts are restored in
   one transaction over the live schema, the caches are cleared, and
   maintenance goes back exactly as it was, whether the restore worked or not.
   If the tab closes between the code and the restore, maintenance stays on
   until someone turns it off; the backups page says so and links to
   Settings. Each run ticket works once (across instances only when Redis
   is configured).

What a restore keeps as it is now: users, roles, role permissions, MFA
recovery codes, passkeys, the audit log, sessions, sign-in tokens and MFA
challenges, plus Prisma's migration history, so a restore never locks anyone out, erases history or confuses the next deploy. A restored
row that names a user who no longer exists loses that link; a row that cannot
exist without its user is left out, and the result says how many. The restore
writes its own audit row inside the same transaction.

The safety backup is marked as an **Undo copy** for 30 days: open it and use
**Undo this restore** (the same four steps, with the parts that restore
replaced already ticked). It is never pruned in that window and does not
count toward retention. Taking it never prunes either, so retention cannot
delete the backup about to be restored. A restore and a backup share one
lock, so the nightly backup never runs in the middle of a restore.

Backups over 40 MB of compressed data are refused on the page; use the
command line below.

### From the command line

Command-line restores go only into a schema this project owns (`sahan` or
`sahan_test`).

```
pnpm db:backup list
pnpm db:backup verify <id>                     # download, decrypt, check; writes nothing
pnpm db:backup restore <id> --schema sahan_test
```

`restore` checks every object (seal, checksum, row count) before it touches
the database, then inserts everything in one transaction: parents before
children, sequences reset, every table re-counted. Any failure rolls it all
back. By default it refuses tables that already have rows; `--replace`
truncates them first.

To replace live data:

1. Create a Neon branch of the current database (instant), so today's state
   stays recoverable whatever happens.
2. Restore into `sahan_test` and check it.
3. `pnpm db:backup restore <id> --schema sahan --replace --yes-replace-live`
4. Clear the caches (Admin > Settings > Clear system cache).

If the schema changed since the backup, restore stops on columns the target
no longer has; `--allow-column-drift` drops their values instead.

## Limits

- Each table is compressed in memory before upload, up to 256 MB of rows per
  table; past that the backup stops with a clear error (it needs multipart
  uploads first).
- Neon keeps its own point-in-time history as well (the project's history
  retention). These backups add copies outside Neon, kept for months.

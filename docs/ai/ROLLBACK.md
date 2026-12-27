# Rollback recipes: git, Vercel, database. Read before any revert.

Last updated: 2026-12-26

Facts: repo merges PRs with merge commits into `master` (`git log --merges --first-parent master` shows `Merge pull request #NNN`). Production deploys from `master` on Vercel (per project notes). Database restores: `docs/backups.md`.

## 0. Destructive commands: owner approval first

These discard work or rewrite shared history. Do not run without explicit owner approval in the current chat:

- `git reset --hard`
- `git push --force` / `git push --force-with-lease`
- `git restore -- <path>` and `git checkout -- <path>` (discard uncommitted edits to a file)
- `git clean -fd`
- `git branch -D`

Never run `git commit`, `git push`, `git reset`, `git revert`, or `git checkout` on an AI's behalf unless the owner asks in that turn.

## 1. Revert a merged PR (safe, no history rewrite)

Use a new branch and a new PR. Do not revert on `master` directly.

```
git fetch origin
git switch -c revert/pr-<NNN> origin/master
git revert -m 1 <merge-sha>
git push -u origin revert/pr-<NNN>
gh pr create --base master --title "Revert #<NNN>" --body "Reverts <merge-sha>"
```

- If the PR added a migration that production has already applied, keep its file. Run `git checkout <merge-sha> -- prisma/migrations` after the revert, commit, then push (see section 6).
- `-m 1` keeps the first parent (`master`) and undoes the PR's changes.
- Find `<merge-sha>` with `git log --merges --first-parent master -n 40 --format='%h %s'`.
- Reverting a merge is one-way: re-applying the PR later needs a revert of the revert.

## 2. Revert a single commit

Same branch-and-PR pattern as section 1, without `-m`:

```
git switch -c revert/<short-sha> origin/master
git revert <sha>
```

Resolve conflicts by hand. Do not force-push to fix them.

## 3. Restore one file from an older commit

Brings the file back to its state at `<sha>` without touching other files:

```
git restore --source=<sha> -- <path>
```

Then review with `git diff --staged` and commit on a branch, as in section 1. Note: `git restore --source` changes the working tree only, so the file must still be committed.

## 4. Recover lost work with reflog

Reflog keeps HEAD movements for about 90 days by default (git default `gc.reflogExpire`):

```
git reflog -n 30
git branch recover/<name> <sha-from-reflog>
```

Create a branch first. Do not `reset --hard` back to a reflog entry without owner approval.

## 5. Vercel: roll back production

The fastest rollback is in the Vercel dashboard, not git:

1. Open the project, then Deployments.
2. Select the last good production deployment.
3. Use "Instant Rollback" or "Promote to Production" (labels can change; check the current UI).

Then revert the bad commit on `master` (section 1) so the next deploy does not bring it back.

Note: an instant rollback restores code only. It does not undo database changes (section 6).

## 6. Database: forward-only migrations

- Prisma migrations apply in order (`prisma migrate deploy`, run by `scripts/migrate-on-build.mjs` at build).
- Do not edit or delete a migration that has been applied. Write a new migration that corrects the schema.
- To undo a bad migration: write a new forward migration (for example, re-add a dropped column with a data backfill). Test it on the e2e database first.
- Data restore uses the nightly backup system (`docs/backups.md`): restore needs the `restoreBackups` permission (developers and super admins). It takes a pre-restore backup first, and "Undo this restore" is documented there.
- Command-line restore: `pnpm db:backup restore <id> --schema <schema>`. Targets must be a schema the project owns. Do this only with owner approval.

## 7. Checklist after any rollback

- [ ] Revert PR merged on `master`, or deploy rolled back, not both left inconsistent.
- [ ] Database state checked against the migration history (`pnpm db:migrate:status`).
- [ ] `docs/ai/DIFFS.md` gets a row for the revert.
- [ ] `docs/ai/BUGS.md` gets a row (cause, fix).

## 8. AI upgrade, release 1: what a rollback does

Migrations added since `60251c6` (checked by reading `prisma/migrations`):

- `20261222130000_ai_strict_limits`: creates `ai_strict_counters`. Only `CREATE TABLE` and `CREATE INDEX`.
- `20261222140000_health_state`: creates `health_state`. Only `CREATE TABLE`.

Both are additive. Code on `master` (before the AI branch) never reads or writes these tables, so rolling back the code is safe for the database. Do not drop the tables on a rollback. The `ai_*` tables, `ai_setup` and the `user_sessions.stepUpAt` column came in `20261222120000_ai_setup`, which was already in the base commit and applied on 2026-12-22 (HANDOVER.md). Code on `master` ignores them too.

What changes for the site after a code rollback:

- Code on `master` reads the environment only. The saved chains, paid-use grants, provider limits, switches and prices stop applying, and the environment values apply again.
- Code on `master` does not open saved credentials. Provider keys must stay in Vercel until the owner is satisfied (design section 16). Keep `AI_CREDENTIALS_KEY` and `AI_CREDENTIALS_KEY_PREVIOUS` set; `master` ignores them.
- Rolling forward again resumes the saved setup, because the configuration rows (`ai_config_versions`) are kept.
- The strict-limit counters keep counting only while the new code runs. A rollback can therefore let a provider go past a strict limit that the new code would have stopped. Check the provider's own usage before enabling a strict limit again.

- Portfolio 4.0.0 adds `dailyNeurons` to Cloudflare's strict limits. An older build refuses a saved AI configuration that has it, because its schema is strict. It is there only after a developer saves Cloudflare's neurons by hand. Before rolling back below 4.0.0, restore a version from before that save (AI, History).

If a rollback is needed on a database that has already been used by the new code, write a new forward migration for any schema change. Do not edit `20261222130000_ai_strict_limits` or `20261222140000_health_state`.

## 9. Media accounts (portfolio 4.1.0): what a rollback does

**Merging to `master` applies the migration to production.** The production build runs `prisma migrate deploy` (`scripts/migrate-on-build.mjs`). Get the owner's approval before the merge, not after.

`20261226120000_media_accounts` only adds things: the tables `media_accounts` and `media_upload_chains`, the enum `MediaOrigin`, the value `AUDIO` on `MediaKind`, and the column `media_assets.origin` with the default `UPLOAD`. It changes and removes nothing. Do not drop any of it on a rollback.

What changes for the site after a code rollback to 4.0.0:

- The old code knows the Environment accounts only. Panel accounts, upload chains and caps stay in the database and are ignored. Rolling forward resumes them.
- New files go to the Environment accounts again, in slot order. With no `CLOUDINARY_*` and no `MEDIA_ACCOUNT_<n>_*`, uploads are off. **Keep those variables in Vercel until the owner is satisfied.**
- Files on a panel account keep working for visitors: each file stores its full public address.
- An imported account keeps its id, so its files can still be deleted while its variables are there. A file on an account that exists only in the panel cannot be deleted: the delete fails and the file stays in the trash for a later try.
- Previews from panel accounts may be blocked in the admin, because the old content policy does not allow their hosts.
- Keep `MEDIA_CREDENTIALS_KEY` set. The old code ignores it, and a roll forward needs it.

Two risks when **Sync site files** was used before the rollback:

- The old code does not know site files. It could delete one that nothing uses, and its original on Cloudinary with it. There is no second copy on the site. **Do not delete media in the admin while rolled back.**
- The old code does not know the kind `AUDIO`, so a library page with a music track on it will probably fail. This follows from how Prisma reads enums and was not tried.

If the data must change for the old code, write a new forward migration. Do not edit `20261226120000_media_accounts`.

## 10. Moving files (portfolio 4.2.0): what a rollback does

`20261227120000_media_moves` only adds the tables `media_moves` and `media_move_items`. Do not drop them on a rollback.

- Files that moved keep working: their saved addresses are the new ones, and 4.1.0 reads them as usual.
- A running move stops. Files that have not switched stay where they were. Rolling forward resumes it.
- Old copies are no longer deleted and use storage until the roll forward.
- **Do not remove a Media account while rolled back.** 4.1.0 does not know that a move still needs it, and its old copies could then never be deleted by the site. Do not point that account at other storage either, until its old copies are deleted: the clean-up uses the account's current storage.

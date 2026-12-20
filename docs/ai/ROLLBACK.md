# Rollback recipes: git, Vercel, database. Read before any revert.

Last updated: 2026-12-20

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

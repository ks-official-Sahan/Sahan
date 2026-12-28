#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json `ignoreCommand`). Exit 0 skips the
# build, any other code builds.
#
# Why: every deployment starts with an empty ISR cache and fills it again,
# about 3,000 ISR write units for this site. Hobby includes 200,000 a month,
# and December 2026 had 189 deployments (docs/ai/DECISIONS.md).
#
# - Preview deployments are skipped: CI already builds and tests each PR.
# - A production deployment is skipped when nothing the site is built from
#   changed since the last one that succeeded.
# - Any doubt builds: no previous SHA, or a SHA the shallow clone lacks, makes
#   `git diff` fail, and a failure is not exit 0.

[ "$VERCEL_ENV" = "production" ] || exit 0
[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] || exit 1

git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . \
  ':!docs' ':!e2e' ':!.github' ':!.changeset' ':!*.test.ts' ':!*.test.tsx'

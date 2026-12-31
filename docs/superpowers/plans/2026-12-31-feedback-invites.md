# Feedback invites implementation plan

**Goal:** single-use, expiring links that ask one person for Feedback.
**Spec:** `docs/superpowers/specs/2026-12-31-feedback-invites-design.md`
**Constraints:** no new dependency; additive migration only; audit in the mutation's transaction; no push or production migration without the owner's word.

- [x] 1. Data: `FeedbackInvite` model, `Feedback.invited`, migration, `repos.feedbackInvites`, backup group.
- [x] 2. Submit: `saver(area, check)`, `submitFeedback` with `meta.invite`, `lib/feedback/invites.ts`, API route. Tests: one use, two at once, resting, dead link, spam, failed save.
- [x] 3. Public page `/f/[token]`, prefilled form, proxy 404, headers, tracking exclusions.
- [x] 4. Admin: actions, email, page, "Invited" label.
- [x] 5. Prune job, privacy text, docs, version 4.5.0.
- [x] 6. Types, lint, unit tests, real-database concurrency test, e2e.

**Review focus:** two submits at once; a link previewer opening it; a link revoked while its page is open; a lost response then a retry; a database rest between open and submit.

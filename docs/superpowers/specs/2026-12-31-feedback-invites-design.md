# Feedback invites: design

Agreed with the owner on 2026-12-31. Term: GLOSSARY.md, "Feedback invite".

## Why

Ask a named client for Feedback with a short link, as sign-in links do, that works once and does not live forever.

## Behaviour

- A developer or super admin (`feedback:approve`) creates an invite at `/admin/feedback/invites`: name, optional email, service and note (300 characters). The link is shown once to copy and, when asked, emailed. No reminders.
- The link is `/f/<token>`, a signed random token (`createToken`). Only its hash is stored. "New link" replaces it and restarts the 30 days, for Open and Expired invites. A new invite to the same email revokes that person's Open one.
- The invitee sees a greeting, the note and the normal form, prefilled and editable.
- Used: a thank-you. Expired, Revoked or replaced: "This link no longer works" and a button to `/feedback`. A code this site never signed: a 404.
- Invited Feedback is always Pending: the spam score is stored but does not reject it. It carries an "Invited" label in the admin only.
- An unused link expires 30 days after it was made, opened or not. Opening never uses it up. There is no "opened" status: scanners open links.
- Invites are deleted 30 days after they are Used, Expired or Revoked.
- The public form stays open. Rate limits, the person check and the duplicate check apply to both.

## Single use

The Feedback and the claim of its invite commit in one transaction; a lost claim rolls both back. While the database rests, the post is queued (`lib/neon/outbox`) and a Redis key marks the link used. If the queued claim then finds the link dead, the Feedback stays as ordinary Pending Feedback, so nothing a client wrote is lost.

## Approaches

1. Own `feedback_invites` table (chosen): single use, revocable, nullable email, separate from account access.
2. Signed link without a row, like sign-in links: cannot be used up or revoked.
3. A new purpose in `auth_tokens`: needs an email and mixes clients with account tokens.

## Privacy

Invite paths are kept out of page views, Vercel Analytics, the chat widget, search engines and referrers. The privacy page says who may get an invite email and how long an invite is kept.

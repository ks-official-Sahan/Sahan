# Roadmap (atomic tasks, one per prompt)

Purpose: scoped follow-up tasks. Give the AI one task per prompt. Only known follow-ups are listed. No invented features.

Last updated: 2026-12-20

Rules for every task:
- Read `docs/ai/CHECKLIST.md` and `docs/ai/HANDOVER.md` first.
- Admin actions: `authorizeAction(permission)` first, then `hasPermission` for routes, then logic (AGENTS.md).
- Run only the affected e2e tests.
- No commit, push or ship unless the owner asks.

## Open tasks

### A. Chat conversation detail page, or remove row links
- Goal: rows in the conversations list link to `/admin/chatbot/conversations/<sessionId>`, which 404s today. Either build the detail page or remove the row links.
- Verified: `app/admin/(panel)/chatbot/conversations/` has only `page.tsx` and `skeleton.tsx` (no `[sessionId]` route). Row links are in `components/admin/chatbot/ConversationsClient.tsx` (lines 63 and 65).
- Files: new `app/admin/(panel)/chatbot/conversations/[sessionId]/page.tsx` (build path), or edit `components/admin/chatbot/ConversationsClient.tsx` (remove path). Data: `lib/data/chat.ts`, `lib/data/prisma/chat.ts`.
- Acceptance: row click opens the detail (or no link exists). No 404. Unauthorized user gets `notFound()`. Run chatbot-admin e2e.
- Size: S (remove links) or M (build page).

### B. Cookie banner covers footer Legal links at 640px and up
- Goal: while the banner is open at >=640px, footer Legal links stay reachable (bottom padding or offset).
- Files: `components/site/consent/ConsentGate.tsx`. Footer component: locate under `components/site/` (not verified here).
- Acceptance: at 640px and 1280px, all footer Legal links clickable with banner open. Run consent e2e.
- Size: S.

### C. Verify analytics loads only after "Allow analytics" (Vercel preview)
- Goal: `/_vercel/insights/script.js` is requested only after the visitor accepts analytics.
- Verified: git history has commit c62024c "Install Vercel Web Analytics". `@vercel/analytics` and `@vercel/speed-insights` are mounted only by `components/site/consent/ConsentGate.tsx` when consent is granted.
- Files: `components/site/consent/ConsentGate.tsx`, the analytics mount (locate), `app/(site)/privacy/page.tsx`.
- Acceptance: on a Vercel preview, network log shows no insights script before accept; shows it after accept.
- Size: S. Verification only, unless a code fix is needed.

### D. One backup restore rehearsal on a non-production database
- Goal: prove a backup restores on a scratch database. Compare row counts.
- Files: `docs/backups.md` (Restoring section), `lib/backup/run.ts`, `lib/backup/admin-restore.ts`, `lib/backup/groups.ts`.
- Acceptance: restore on a non-production DB, counts match the snapshot. No change to production DB.
- Owner rule (HANDOVER.md): no real restore without explicit owner approval. Do not run it from an AI session.
- Size: M.

### E. Confirm AI provider and processor names in /privacy match production env
- Goal: names listed in `/privacy` match the providers actually configured in production.
- Files: `app/(site)/privacy/page.tsx`, `docs/legal.md`. Compare with the env names in `docs/ai/ENV.template.md` (AI providers section). Check names only, never values.
- Acceptance: each named processor maps to a configured provider or is removed. Owner signs off.
- Size: S.

### F. Confirm age-16 basis under Sri Lanka PDPA guidance
- Goal: confirm the age-16 statement in the legal pages against official guidance.
- Files: `app/(site)/privacy/page.tsx`, `docs/legal.md`.
- Note: the owner listed this item. The repo text was not checked for the "16" statement in this pass.
- Acceptance: written source for the basis, or wording changed. Owner approves.
- Size: S. Research task, no code.

### G. Redis-less instances: backup lock and restore tickets are per instance only
- Goal: when Redis is off (`REDIS_ENABLED=false` or unset Upstash vars), the backup lock and single-use restore tickets hold only inside one instance. Decide: require Redis in production for these, or move them to the database.
- Files: `lib/backup/run.ts`, `lib/backup/admin-restore.ts`, `docs/backups.md`, `docs/ai/ENV.template.md` (Redis section).
- Acceptance: with two instances and no Redis, a second concurrent backup or restore ticket is blocked, or docs state the limit and the guard is enforced.
- Size: M.

### H. Remaining guideline items not started: font trials, 3D and hero interactions
- Goal: one item per prompt. (1) font trial on one page. (2) one hero interaction (GSAP or motion).
- Verified: `gsap` (^3.13.0) and `motion` (^14.0.0) are in `package.json`. No hero component path verified yet. Locate before starting.
- Acceptance: reduced-motion respected. Lighthouse and visual check on the one page. Owner picks the page first.
- Size: L each. Split further before prompting.

## TODO and FIXME scan

Command: `grep -rn "TODO\|FIXME" app lib components proxy.ts | head -40`. Result: no matches. No real TODO or FIXME comments in those paths at 2026-12-20.

# Legal pages, cookie consent and data requests

The public site's PDPA (Sri Lanka, Act No. 9 of 2022, as amended) surface.
The policy text is plain-language and was written from the code, not by a
lawyer. Have it reviewed before relying on it.

## Pages

| Path | File | Purpose |
| --- | --- | --- |
| `/privacy` | `app/(site)/privacy/page.tsx` | What is collected, why, processors, retention, rights |
| `/privacy/request` | `app/(site)/privacy/request/page.tsx` | Data request form (see, correct, delete) |
| `/cookies` | `app/(site)/cookies/page.tsx` | Cookies and browser storage, the consent choice |
| `/terms` | `app/(site)/terms/page.tsx` | Terms of use |
| `/refunds` | `app/(site)/refunds/page.tsx` | No payments on the site; project agreements decide |

All share `components/legal/LegalPage.tsx`. Its `LEGAL_UPDATED` constant is
the "Last updated" date on every page: change it whenever the substance of
any page changes. The footer's "Legal" group links all of them plus the
"Cookie settings" button.

## Cookie consent

- One essential cookie, `sahan_consent` (`lib/consent.ts`), stores the choice.
  Its lifetime is the re-ask schedule: "Allow analytics" lasts 12 months,
  "Essential only" 12 hours, then the banner asks again.
- Only "Allow analytics" loads Vercel Analytics and Speed Insights
  (`components/site/consent/ConsentGate.tsx`). They load only on Vercel.
- The site's own page-view counter (analytics-kit, `/api/collect`) sets no
  cookie and stores only a daily-rotated hashed visitor id, so it runs
  whatever the choice is.
- The banner appears 30 seconds after a first visit's load, or sooner once
  the visitor scrolls halfway down. It is non-modal and never takes focus.
  Both buttons look the same.
- The cookie is written by script, then re-set by `POST /api/consent` from a
  response header, because Safari caps script-written cookies at 7 days.
- Going from "allowed" to "essential only" reloads the page, because scripts
  already loaded cannot be unloaded.

## Data requests

- `/privacy/request` posts JSON to `app/api/privacy-request/route.ts`
  (Turnstile, timing token, honeypot, `privacy:ip` 3/hour and
  `privacy:global` 60/hour rate limits).
- Each request is stored as a Lead with source `privacy-request` and topic
  `Privacy request: <kind>`, and emails the owner. It is never spam-scored or
  deduplicated. Use the "Data requests" filter in Leads to list them.
- The owner email is best-effort: nothing is sent when
  `RESEND_RECIPIENT_EMAILS` is empty, and a failed send does not fail the
  request. Check Leads regularly so no request is missed.
- The PDPA asks for a written reply within one month, free of charge.
- Deleting someone's data, in this order:
  1. **Chat sessions first.** In Admin, Chatbot, Conversations, find rows whose
     Contact is their email and press Delete (needs "Configure chatbot"). This
     erases the session and all its messages. Do it before the Lead: deleting a
     Lead only clears the session's link, so the email no longer shows there.
  2. Their Leads and Feedback, in the admin.
- What stays after deletion, and must not be reported as deleted:
  - The audit log keeps the deleted Lead's name and email in its
    `inquiry.deleted` entry for the audit retention period (365 days by
    default, `AUDIT_RETENTION_DAYS`), as a record that the request was handled.
    Tell the person this in your reply. Deleted chat sessions keep only their id
    in the audit log.
  - Trash empties after 30 days, and backups roll off on their own schedule
    (14 daily, 8 weekly, 6 monthly), which the privacy policy states.

## When you add something that collects data

Update `/privacy` (what, why, retention), `/cookies` if it stores anything in
the browser, the processor list if it uses a new service, and
`LEGAL_UPDATED`. A new non-essential script goes behind `ConsentGate`.

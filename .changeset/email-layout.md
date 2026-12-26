---
"@sahan-sac/email-kit": minor
---

A new email layout that holds in Outlook, Gmail and Apple Mail, with dark mode.

- `renderEmail` content takes `status`, `code`, `quote`, `notice` and `button.note`. Each is escaped and also in the text part.
- The theme takes `accentDark` and `mark` (one or two letters beside the brand name when there is no logo).
- Existing calls work unchanged. The HTML itself is different, so update any snapshot you keep of it.

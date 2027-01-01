# @sahan-sac/email-kit

## 0.9.1

### Patch Changes

- b4e955f: Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.

## 0.9.0

### Minor Changes

- 763ca17: A new email layout that holds in Outlook, Gmail and Apple Mail, with dark mode.
  
  - `renderEmail` content takes `status`, `code`, `quote`, `notice` and `button.note`. Each is escaped and also in the text part.
  - The theme takes `accentDark` and `mark` (one or two letters beside the brand name when there is no logo).
  - Existing calls work unchanged. The HTML itself is different, so update any snapshot you keep of it.

## 0.8.2

### Patch Changes

- 82448cb: Package metadata names the author and links to https://sahansachintha.vercel.app. No code changes.

## 0.8.1

### Patch Changes

- 865bb94: Released through npm Trusted Publishing, so each version carries a provenance statement naming the workflow that built it. No code change.

## 0.8.0

### Minor Changes

- `messageIdForms` (tracking) gives both spellings of a provider message id, bare and in angle brackets, so a delivery event finds its record whichever one the provider sends. A Brevo `unauthorized` answer caused by the authorised-IP restriction is classed `brevo_ip_not_authorised`, and Resend's `validation_error` is refined to `resend_domain_not_verified` or `resend_testing_recipients_only` when its message says so.
  
  One sender display name for every provider: `BREVO_SENDER_NAME`, falling back to `RESEND_SENDER_NAME`, now names the Brevo API and SMTP senders whenever their address carries no name of its own (before, `BREVO_SENDER_NAME` applied only together with `BREVO_SENDER_EMAIL`, and the SMTP sender never got a name).
  
  `parseBrevoEvents` also accepts the event names Brevo's webhook form uses (`hardBounce`, `softBounce`, `invalid`) and `unique_proxy_open`.

## 0.7.0

### Minor Changes

- ef82ca5: `signInLinkMessage` takes an optional `renewal` flag: subject, heading, opening line and footnote explain that the link was sent automatically because the previous one is about to expire. No change when unset.

## 0.6.0

### Minor Changes

- 1ac3d8a: Generic SMTP provider (`./providers/smtp`): any relay, optional AUTH, TLS required in production, plain allowed elsewhere (local Mailpit). `SmtpConfig.user` and `pass` are now optional. `renderEmail` takes an optional `theme` (`accent`, `canvas`, https `logoUrl`) for per-send brand tokens; invalid values fall back to the neutral layout. No change when the new options are unset.

## 0.5.0

### Minor Changes

- A sign-in link can be prepared for an email, and the email package writes the message. A copy of that message leaves the link out.

## 0.4.0

### Minor Changes

- 9c6a58d: Brevo transactional API provider (`./providers/brevo-api`, plain fetch), now first in `auto` mode: Brevo API, then Resend, then Brevo SMTP. `EMAIL_PROVIDER_ORDER` and a `preferred` argument to `providerOrder()` move providers to the front. A per-provider daily quota (`./quota`, Brevo default 300) skips a provider at its limit. Delivery tracking (`./tracking`): Svix-verified Resend webhooks, bearer-checked Brevo webhooks, normalized events and a forward-only `nextStatus()`. `createEmailService` takes optional `quota` and `track` dependencies; messages take an optional `ref`, sent as a provider tag.

## 0.3.0

### Minor Changes

- Allow Nodemailer 8 alongside Nodemailer 10 so email-kit can be installed with Auth.js, whose optional Nodemailer peer currently supports versions 7 and 8.

## 0.2.0

### Minor Changes

- d809ef4: `resend` and `nodemailer` are optional peer dependencies now, so an app installs only the provider SDKs it sends with. The root entry no longer re-exports the Resend and SMTP providers: import `createResendProvider` from `@sahan-sac/email-kit/providers/resend` and `createSmtpProvider` from `@sahan-sac/email-kit/providers/brevo-smtp`, and add `resend` and/or `nodemailer` to the app's dependencies. The capture provider stays at the root.

### Patch Changes

- 5e7f3cb: The build shares modules between subpaths (code splitting) instead of copying them into each one. Before, a class imported from two subpaths was two different classes, so `instanceof` failed (for example `EmailGuardError` from `@sahan-sac/email-kit/guards` against an error thrown through `./layout`), and module-level state such as caches existed once per subpath.

## 0.1.0

### Minor Changes

- 96af455: First release: Resend and SMTP (Brevo) providers with ordered fallback, a capture provider for tests, header-injection and address guards, a typed env schema (`emailEnvSchema`, including `EMAIL_CC`), provider health, Brevo delivery diagnostics, and one escaped HTML/text layout whose `copy` mode makes a redacted CC version with every link left out (`copyRecipients` picks who gets it).

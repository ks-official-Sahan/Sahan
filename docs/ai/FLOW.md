# Data flow

How user data moves across public forms, admin actions, sign-in, consent and chat.
Last updated: 2026-12-20

Each arrow names the code it comes from. Full rules: [`AGENTS.md`](../../AGENTS.md). Structure: [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Public form submit (contact, feedback, privacy request)

Shared pipeline. Each route differs only in order details and the table below.

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as proxy.ts
  participant R as Route handler
  participant RL as lib/cache/ratelimit (limit)
  participant Z as Zod schema
  participant T as Token + Turnstile
  participant S as createInquiry (lib/inquiries)
  participant DB as Postgres (Inquiry)
  participant E as after() email

  B->>P: POST /api/contact|feedback|privacy-request
  P->>P: origin check (unsafe method on /api)
  P->>R: forward
  R->>R: readBodyText (size cap) and origin (isAllowedOrigin)
  R->>RL: limit per IP hash, plus global bucket
  RL-->>R: ok or 429 + Retry-After
  R->>Z: safeParse form (400 on fail)
  R->>T: verifyToken(INTERNAL_SIGNING_SECRET), then checkTurnstile
  T-->>R: ok or 403
  R->>S: createInquiry (dedupe via findRecentDuplicate)
  S->>DB: insert Inquiry (feedback: submitFeedback)
  R-->>B: 200 JSON
  R->>E: after(): notify owner, auto-reply (contact, not SPAM)
```

Route specifics (verified in the route files):

| Route | Content-type / size | Origin | Rate limit buckets | Token + Turnstile action | Stores |
|-------|---------------------|--------|--------------------|--------------------------|--------|
| `app/api/contact/route.ts` | body cap 16 KB | local check | `contact:ip`, `contact:global` | contact token, `TURNSTILE_CONTACT_ACTION` | `Inquiry` (`contact-form`) |
| `app/api/feedback/route.ts` | multipart/form-data, optional avatar | local check | `feedback:ip`, `feedback:global` | feedback token, `TURNSTILE_FEEDBACK_ACTION` | `Feedback` via `submitFeedback` (`lib/feedback/service`). With an `invite` token from `/f/<token>`: 410 when the invite is no longer open, 409 while another post with it is being stored |
| `app/api/privacy-request/route.ts` | JSON required (415 otherwise), 413 if too large | local origin (403) | rate limit (see route) | `TURNSTILE_PRIVACY_ACTION` | `Inquiry` (`privacy-request`) |

Notes: `proxy.ts` origin check covers all unsafe `/api/*`; routes also check origin locally.
- Owner notify and auto-reply run in `after()`; a notify failure logs and does not change the 200. Contact skips mail when status is SPAM.

## 2. Admin Server Action (mutation)

Example: `publishProjectAction` in `lib/actions/works.ts`. Same shape across `lib/actions/*`.

```mermaid
sequenceDiagram
  participant U as Admin UI (form)
  participant A as Server Action
  participant G as authorizeAction (lib/actions/guard.ts)
  participant TX as withTx (lib/data)
  participant DB as Postgres
  participant AU as audit (lib/admin/audit)
  participant C as invalidate(plan) (lib/cache)
  participant N as Next cache

  U->>A: submit (FormData)
  A->>G: authorizeAction("publishCollections")
  alt not allowed
    G-->>A: { ok: false, error }
    A-->>U: fail(message)
  else allowed
    G-->>A: { ok: true, user }
    A->>TX: withTx(tx => update + audit(..., tx))
    TX->>DB: BEGIN; UPDATE; INSERT AuditLog; COMMIT
    A->>C: invalidate(forCollection("projects"))
    C->>C: purge Redis tags first
    C->>N: revalidateTag / revalidatePath (public)
    A->>N: revalidatePath("/admin/works/projects") (admin list)
    A-->>U: done(message)
  end
```

Admin API routes use `hasPermission(user, permission)` and `notFound()` on failure, never 403.

## 3. Auth sign-in

Sign-in is Server Actions; `app/api/auth/[...all]` returns 404 for every method.

```mermaid
sequenceDiagram
  participant B as Browser (LoginForm)
  participant SA as startSignIn (lib/actions/auth.ts)
  participant TS as Turnstile (if enabled)
  participant UL as hasValidUnlock (unlock cookie)
  participant EN as attemptSignIn (lib/auth/engine.ts)
  participant DB as Postgres

  B->>SA: email, password, callbackUrl, Turnstile field
  SA->>TS: checkTurnstile (when enabled)
  TS-->>SA: fail = generic check error
  SA->>UL: hasValidUnlock()
  UL-->>SA: no = generic error (same as wrong password)
  SA->>EN: attemptSignIn({ email, password })
  EN->>DB: verify password, create session
  alt mfa_required
    SA->>SA: signInMethods, then TOTP or passkey ticket, or emailed code
    SA-->>B: second step form
    B->>SA: completeSignIn / completeFactorSignIn
  end
  SA-->>B: redirect(safeCallbackUrl)
```

Passkey variant: `passkeySignInOptions` then `completePasskeySignIn`, which applies the `passkey-sign-in:ip` rate limit. Logout: `signOutAction`.

Later requests: `lib/auth/dal.ts` reads the session. `proxy.ts` checks cookies only.

## 4. Consent flow

```mermaid
sequenceDiagram
  participant B as Browser (ConsentGate)
  participant API as POST /api/consent
  participant BC as BroadcastChannel (other tabs)

  B->>B: choose(next): set sahan_consent cookie (instant)
  B->>API: fetch POST { choice }
  API-->>B: Set-Cookie via consentCookie() (full lifetime)
  B->>BC: postMessage(latest choice)
  alt was granted, now denied
    B->>B: window.location.reload()
  else
    B->>B: dispatch sahan:consent-change
  end
  Note over B: Analytics and SpeedInsights render only when choice is granted
```

Lifetimes: `lib/consent.ts`. Page-view beacon `/api/collect` is cookieless.

## 5. Chat (`/api/chat`)

```mermaid
sequenceDiagram
  participant W as ChatWidget (browser)
  participant R as POST /api/chat
  participant RL as limit("chat:ip")
  participant CK as sahan_chat_vid (signed cookie)
  participant CB as runChat (chat-kit)
  participant ST as prismaChatStore
  participant DB as Postgres (ChatSession, ChatMessage)

  W->>R: { sessionId, message } (sessionId made client-side)
  R->>R: chatbot enabled? else 503
  R->>R: origin check (isAllowedOrigin), 403 on fail
  alt IP known
    R->>RL: limit by IP hash
  else IP unknown
    R->>CK: verify signed visitor id, limit by visitor id
  end
  R->>R: Zod: sessionId 8-128 chars; message 1-1000 chars
  R->>CB: runChat with knowledge and site guidance
  CB->>ST: read or write session history
  ST->>DB: ChatSession / ChatMessage
  R-->>W: reply (Set-Cookie sahan_chat_vid if new visitor)
```

## 6. AI request (text, through a chain)

```mermaid
sequenceDiagram
  participant R as Route (blog, chat, SEO helpers)
  participant RT as loadAiRuntime(purpose) (lib/ai/runtime.ts)
  participant CR as readCredentialedEnv (lib/ai/credentials/server.ts)
  participant RC as resolveChain (ai-core chain.ts, config.ts)
  participant SR as reserve (strict limits, lib/ai/strict/reserve.ts)
  participant E as createAiService (ai-core providers.ts)
  participant AF as after(): recordAiRun, health outcome (lib/health/record.ts)
  participant DB as Postgres (ai_*, health_state)

  R->>RT: purpose
  RT->>CR: sealed sets, opened in memory for this request
  RT->>DB: saved configuration (newest version), usage, open incidents
  RT->>RC: config, environment, usage, incident state
  Note over RC: nothing saved: realProviders(env, purpose), unchanged
  RC-->>RT: ordered entries, plus skipped entries with reasons
  RT-->>R: providers, reserve
  loop each entry, in order
    E->>SR: reserve the largest possible use (strict limits only)
    alt reservation refused
      SR-->>E: not sent, next entry
    else reserved
      E->>E: attempt (401, 402, 403 skip the group's other entries in this request; the failing entry cools)
    end
  end
  E-->>R: first valid answer, or the reason none answered
  R->>AF: after the response: request row, daily totals, incident transition
  AF->>DB: writes; a failed write is logged, never fails the visitor
```

## 7. Admin AI action that needs the unlock

```mermaid
sequenceDiagram
  participant U as AI page (client)
  participant A as Server Action
  participant G as authorizeAction(permission) (lib/actions/guard.ts)
  participant C as Core function (lib/ai/admin/*.ts)
  participant S as requireStepUp(actor) (lib/auth/step-up.ts)
  participant DB as Postgres (user_sessions.stepUpAt, AuditLog)

  U->>A: save (input)
  A->>G: permission check first
  alt not allowed
    G-->>A: { ok: false, error: "You do not have permission to do that." }
    A-->>U: refused with that message
  else allowed
    A->>C: input, deps
    C->>S: check the window
    alt window closed
      S-->>C: step_up_needed
      C-->>U: step_up_needed; the page opens the unlock dialog, then sends the same save again
    else window open
      C->>DB: one transaction: write the change and its audit row
      C-->>U: saved, with the new version
    end
  end
```

## 8. Media upload

```mermaid
sequenceDiagram
  participant U as Upload dialog (browser)
  participant S as GET /api/admin/uploads/sign
  participant R as Media registry and Upload chains (lib/media/)
  participant P as Storage service
  participant A as registerUpload (Server Action)
  participant DB as Postgres

  U->>S: file name, size, chosen account or none, accounts to skip
  S->>S: uploadMedia permission, origin, rate limit, type and size
  S->>R: accounts for this type
  Note over R: panel accounts that passed their test, in the order of the type's chain, else the Main chain<br/>no usable panel account: the Environment accounts, in slot order
  R-->>S: first account that is not full, read-only or over its cap
  alt none, or the chosen account cannot take it
    S-->>U: refused, with the reason
  else
    S-->>U: signature or presigned PUT for that account
    U->>P: the file, straight from the browser
    alt full, too busy, down or keys refused
      U->>S: ask again, skipping this account (never when the account was chosen)
    else stored
      U->>A: account, id, folder
      A->>P: check type and size with the service
      A->>DB: one transaction: hold the account, save the asset and its audit row
      A-->>U: saved
    end
  end
```

# ADR 0002: A separate key for saved AI credentials

- Status: accepted (ticket #136, release 1 of the AI core, spec #130)
- Date: 2026-12-22
- Owner: Sahan
- Design: [2026-12-22-ai-core-release-1-design.md](../superpowers/specs/2026-12-22-ai-core-release-1-design.md), section 5
- Format follows [ADR 0001](./admin-cms-adr.md): context, decision, consequences.

## 1. Context

Provider keys can now be saved in the admin panel, sealed in the database, instead of only in the environment. The seal needs a secret. The obvious candidate is `INTERNAL_SIGNING_SECRET`, which signs internal tokens and is already in use.

`docs/ai/ENV.template.md` tells operators they may rotate `INTERNAL_SIGNING_SECRET` at any time. Rotating it would make every stored credential unreadable at once.

## 2. Decision

Saved credentials are sealed with `AI_CREDENTIALS_KEY`, a secret that nothing else uses. It is never reused for signing, sessions, media or unlock codes. It is read only by `lib/ai/credentials/server.ts` and passed down as a parameter; the sealing code in `packages/ai-core/src/seal.ts` never reads the environment.

- AES-256-GCM. A key is derived with HKDF from the secret (at least 32 characters).
- A fresh random IV for each value. The provider id and field name are bound as additional data.
- Each sealed value names its key (a 12-character id derived from the key), so a later ticket can rotate keys without guessing.
- Without a valid key, saving is off with the reason shown. Environment keys keep working, and the site still starts.

## 3. Consequences

- Rotating `INTERNAL_SIGNING_SECRET` does not touch saved credentials.
- Rotating `AI_CREDENTIALS_KEY` needs the old key until every row is resealed. That is ticket #137 (re-encrypt), not this one.
- Losing `AI_CREDENTIALS_KEY` makes saved credentials unreadable. Operators keep a copy in a password manager; saved credentials are then entered again. Environment keys are unaffected.
- Local and preview deployments that share the production database need the same key, or they use environment keys.
- Backups contain the sealed rows of `ai_credentials`, in the "AI setup" restore group, as design section 8 approves. A backup opens with its own key. Only the saved credentials inside it need `AI_CREDENTIALS_KEY`: without that key a restore still works, but the credentials show as unreadable and must be entered again.

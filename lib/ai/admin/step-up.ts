import "server-only";

import type { AuditEvent } from "@sahan-sac/auth-kit";
import { STEP_UP_WINDOW_MS } from "@sahan-sac/auth-kit/mfa";

// Unlocking the sensitive AI actions for 30 minutes in this session (spec
// section 6). The core takes its dependencies last, so tests use fakes; the
// actions in lib/actions/step-up.ts pass the real ones. Only an authenticator
// app code or a passkey (with user verification) passes here: emailed and
// recovery codes are never wired in. Refused results name the reason, and no
// result or audit row carries a code or credential.

export interface StepUpActor {
  id: string;
  email: string;
  /** The session the window belongs to. */
  sid: string;
  /** Holds manageAi or manageAiProviders. */
  unlockAllowed: boolean;
}

export type StepUpError = "forbidden" | "no_strong_factor" | "limited" | "invalid" | "locked" | "expired";

export interface StepUpDeps {
  now: () => Date;
  hasStrongFactor: (userId: string) => Promise<boolean>;
  /** Counts one attempt against the per-user step-up limit (LIMITS "step-up:user"). */
  limit: (userId: string) => Promise<boolean>;
  /** A STEP_UP ticket for an authenticator-app code; null when refused by the send limit. */
  openTicket: (userId: string) => Promise<string | null>;
  verifyCode: (input: { challengeId: string; userId: string; email: string; code: string }) => Promise<{ ok: true } | { ok: false; reason: "invalid" | "locked" | "expired" | "consumed" }>;
  consumeTicket: (challengeId: string, userId: string) => Promise<boolean>;
  passkeyOptions: (userId: string) => Promise<{ challengeId: string; options: unknown } | null>;
  verifyPasskey: (input: { userId: string; challengeId: string; response: unknown }) => Promise<boolean>;
  /** Sets or ends the window on the session row and writes `event` in the same transaction. */
  writeWindow: (input: { sessionId: string; stepUpAt: Date | null; event: AuditEvent }) => Promise<void>;
  invalidateSession: (sid: string) => Promise<void>;
  audit: (event: AuditEvent) => Promise<void>;
}

export type BeginResult = { ok: true; challengeId: string } | { ok: false; error: StepUpError };
export type BeginPasskeyResult = { ok: true; challengeId: string; options: unknown } | { ok: false; error: StepUpError };
export type CompleteResult = { ok: true; secondsLeft: number } | { ok: false; error: StepUpError };

const event = (action: string, actor: StepUpActor, meta: Record<string, unknown>): AuditEvent => ({
  action,
  actor: { id: actor.id, email: actor.email },
  entityType: "User",
  entityId: actor.id,
  meta,
});

async function gate(actor: StepUpActor, deps: StepUpDeps): Promise<StepUpError | null> {
  if (!actor.unlockAllowed) return "forbidden";
  return (await deps.hasStrongFactor(actor.id)) ? null : "no_strong_factor";
}

async function open(actor: StepUpActor, deps: StepUpDeps, method: "totp" | "passkey", stepUpAt: Date): Promise<number> {
  await deps.writeWindow({ sessionId: actor.sid, stepUpAt, event: event("auth.step_up.unlocked", actor, { method }) });
  await deps.invalidateSession(actor.sid);
  return Math.ceil(STEP_UP_WINDOW_MS / 1000);
}

async function refuse(actor: StepUpActor, deps: StepUpDeps, method: "totp" | "passkey", error: StepUpError): Promise<{ ok: false; error: StepUpError }> {
  await deps.audit(event("auth.step_up.failed", actor, { method, reason: error }));
  return { ok: false, error };
}

export async function beginTotpUnlock(actor: StepUpActor, deps: StepUpDeps): Promise<BeginResult> {
  const denied = await gate(actor, deps);
  if (denied) return { ok: false, error: denied };
  const challengeId = await deps.openTicket(actor.id);
  return challengeId ? { ok: true, challengeId } : { ok: false, error: "limited" };
}

export async function completeTotpUnlock(actor: StepUpActor, input: { challengeId: string; code: string }, deps: StepUpDeps): Promise<CompleteResult> {
  const denied = await gate(actor, deps);
  if (denied) return { ok: false, error: denied };
  if (!(await deps.limit(actor.id))) return { ok: false, error: "limited" };
  const verified = await deps.verifyCode({ challengeId: input.challengeId, userId: actor.id, email: actor.email, code: input.code });
  if (!verified.ok) {
    const error: StepUpError = verified.reason === "locked" ? "locked" : verified.reason === "invalid" ? "invalid" : "expired";
    return refuse(actor, deps, "totp", error);
  }
  // Single use: the verified ticket is consumed in the same step.
  if (!(await deps.consumeTicket(input.challengeId, actor.id))) return { ok: false, error: "expired" };
  return { ok: true, secondsLeft: await open(actor, deps, "totp", deps.now()) };
}

export async function beginPasskeyUnlock(actor: StepUpActor, deps: StepUpDeps): Promise<BeginPasskeyResult> {
  const denied = await gate(actor, deps);
  if (denied) return { ok: false, error: denied };
  const started = await deps.passkeyOptions(actor.id);
  return started ? { ok: true, challengeId: started.challengeId, options: started.options } : { ok: false, error: "no_strong_factor" };
}

export async function completePasskeyUnlock(actor: StepUpActor, input: { challengeId: string; response: unknown }, deps: StepUpDeps): Promise<CompleteResult> {
  const denied = await gate(actor, deps);
  if (denied) return { ok: false, error: denied };
  if (!(await deps.limit(actor.id))) return { ok: false, error: "limited" };
  if (!(await deps.verifyPasskey({ userId: actor.id, challengeId: input.challengeId, response: input.response }))) {
    return refuse(actor, deps, "passkey", "invalid");
  }
  return { ok: true, secondsLeft: await open(actor, deps, "passkey", deps.now()) };
}

/** Ends this session's window. Anyone signed in may lock their own session. */
export async function lockStepUp(actor: StepUpActor, deps: StepUpDeps): Promise<{ ok: true }> {
  await deps.writeWindow({ sessionId: actor.sid, stepUpAt: null, event: event("auth.step_up.locked", actor, {}) });
  await deps.invalidateSession(actor.sid);
  return { ok: true };
}

import { stepUpOpen } from "@sahan-sac/auth-kit/mfa";

// The step-up rule for the admin, free of database code so it is unit tested.
// A passed MFA check (stepUpAt on the session row) unlocks sensitive actions for
// 30 minutes, in that session only. Callers use it as:
//   const check = await requireStepUp(user);
//   if (!check.ok) return { ok: false, error: check.error }; // "step_up_needed": ask, then repeat once
// "session_ended" means the session is gone: refuse, do not ask.

export type StepUpCheck = { ok: true } | { ok: false; error: "step_up_needed" | "session_ended" };

export interface StepUpSessionRow {
  userId: string;
  stepUpAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  disabled: boolean;
}

export function checkStepUp(row: StepUpSessionRow | null, user: { id: string }, now: Date): StepUpCheck {
  if (!row || row.userId !== user.id || row.disabled || row.revokedAt || row.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, error: "session_ended" };
  }
  return stepUpOpen(row.stepUpAt, now) ? { ok: true } : { ok: false, error: "step_up_needed" };
}

/** Reads the session row for each check (never cached), so revocation takes effect at once. */
export function createRequireStepUp(find: (sid: string) => Promise<StepUpSessionRow | null>, now: () => Date = () => new Date()) {
  return async (user: { id: string; sid: string }): Promise<StepUpCheck> => checkStepUp(await find(user.sid), user, now());
}

import "server-only";

import { stepUpSecondsLeft } from "@sahan-sac/auth-kit/mfa";

import { audit, auditSafe } from "@/lib/admin/audit";
import { limit } from "@/lib/cache/ratelimit";
import { repos, withTx } from "@/lib/data";

import { factorsOf, openTicket, consumeChallenge, verifyTotp } from "./mfa";
import { invalidateSessionState } from "./session-store";
import { createRequireStepUp, type StepUpCheck } from "./step-up-rules";
import { passkeys, requestRelyingParty } from "./passkeys";
import type { StepUpDeps } from "@/lib/ai/admin/step-up";

// The MFA window that unlocks sensitive AI actions (spec section 6, #134).
// Use it from a server action or page:
//   const check = await requireStepUp(user);
//   if (!check.ok) return { ok: false, error: check.error };  // "step_up_needed": the page asks, then repeats once
// The window is read from the session row on every check; nothing is cached.

/** Reads the session row fresh. Refuses at once when the session is revoked, expired or its user disabled. */
export const requireStepUp = createRequireStepUp((sid) => repos.sessions.findStepUpState(sid));
export type { StepUpCheck };

/** The real dependencies of the unlock and lock core (lib/ai/admin/step-up.ts). */
export const stepUpDeps: StepUpDeps = {
  now: () => new Date(),
  factors: async (userId) => {
    const row = await factorsOf(userId);
    return { totp: row?.totp ?? false, passkey: (row?.passkeys ?? 0) > 0 };
  },
  limit: async (userId) => (await limit("step-up:user", userId)).ok,
  openTicket: async (userId) => {
    const opened = await openTicket({ userId, purpose: "STEP_UP" });
    return opened.ok ? opened.challengeId : null;
  },
  verifyCode: (input) => verifyTotp({ ...input, purpose: "STEP_UP" }),
  consumeTicket: (challengeId, userId) => consumeChallenge({ challengeId, userId, purpose: "STEP_UP" }),
  passkeyOptions: async (userId) => passkeys.stepUpOptions(userId, { rpID: await requestRelyingParty() }),
  verifyPasskey: async ({ userId, challengeId, response }) => {
    const result = await passkeys.verifyStepUp({ userId, challengeId, response: response as never });
    return result.ok;
  },
  writeWindow: ({ sessionId, stepUpAt, event }) =>
    withTx(async (tx) => {
      await tx.sessions.markStepUp(sessionId, stepUpAt);
      await audit(event, tx);
    }),
  invalidateSession: (sid) => invalidateSessionState(sid),
  audit: (event) => auditSafe(event),
};

/** What the AI overview needs: seconds left in this session's window, and which second factors the user has. */
export async function stepUpPanelState(user: { id: string; sid: string }): Promise<{ secondsLeft: number; factors: { totp: boolean; passkey: boolean } }> {
  const [check, row] = await Promise.all([repos.sessions.findStepUpState(user.sid), factorsOf(user.id)]);
  return {
    secondsLeft: check ? stepUpSecondsLeft(check.stepUpAt, new Date()) : 0,
    factors: { totp: row?.totp ?? false, passkey: (row?.passkeys ?? 0) > 0 },
  };
}

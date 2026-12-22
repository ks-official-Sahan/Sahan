"use server";

import { authorizeAction } from "@/lib/actions/guard";
import {
  beginPasskeyUnlock,
  beginTotpUnlock,
  completePasskeyUnlock,
  completeTotpUnlock,
  lockStepUp,
  type StepUpActor,
} from "@/lib/ai/admin/step-up";
import { stepUpDeps } from "@/lib/auth/step-up";
import { hasPermission, type AuthUser } from "@/lib/auth/dal";

// The Server Actions behind the MFA window (lib/ai/admin/step-up.ts holds the
// rules). Each one is gated by authorizeAction first. Unlocking needs manageAi or
// manageAiProviders; locking is open to anyone signed in.

const FORBIDDEN = { ok: false as const, error: "forbidden" as const };

function actorOf(user: AuthUser): StepUpActor {
  return {
    id: user.id,
    email: user.email,
    sid: user.sid,
    unlockAllowed: hasPermission(user, "manageAi") || hasPermission(user, "manageAiProviders"),
  };
}

/** Six digits, spaces and dashes ignored; anything else is refused before it reaches the check. */
function codeOf(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 20) return null;
  const digits = input.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

export async function beginTotpStepUpAction() {
  const auth = await authorizeAction(null);
  if (!auth.ok) return FORBIDDEN;
  return beginTotpUnlock(actorOf(auth.user), stepUpDeps);
}

export async function completeTotpStepUpAction(input: { challengeId: string; code: string }) {
  const auth = await authorizeAction(null);
  if (!auth.ok) return FORBIDDEN;
  const code = codeOf(input?.code);
  if (!code || typeof input?.challengeId !== "string") return { ok: false as const, error: "invalid" as const };
  return completeTotpUnlock(actorOf(auth.user), { challengeId: input.challengeId, code }, stepUpDeps);
}

export async function beginPasskeyStepUpAction() {
  const auth = await authorizeAction(null);
  if (!auth.ok) return FORBIDDEN;
  return beginPasskeyUnlock(actorOf(auth.user), stepUpDeps);
}

export async function completePasskeyStepUpAction(input: { challengeId: string; response: unknown }) {
  const auth = await authorizeAction(null);
  if (!auth.ok) return FORBIDDEN;
  if (typeof input?.challengeId !== "string" || typeof input.response !== "object" || input.response === null) {
    return { ok: false as const, error: "invalid" as const };
  }
  return completePasskeyUnlock(actorOf(auth.user), { challengeId: input.challengeId, response: input.response }, stepUpDeps);
}

export async function lockStepUpAction() {
  const auth = await authorizeAction(null);
  if (!auth.ok) return FORBIDDEN;
  return lockStepUp(actorOf(auth.user), stepUpDeps);
}

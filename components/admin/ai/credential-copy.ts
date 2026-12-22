import { SUBSCRIPTION_TOKEN_REASON } from "@sahan-sac/ai-core/credentials";
import type { CredentialKeyProblem } from "@sahan-sac/ai-core/seal";

// Text for the saved-credential panel. Kept out of the "use server" action file,
// which may export only actions. No text here ever names or shows a value.

export const CREDENTIAL_REVEAL_MS = 30_000;

/** Whether a revealed value is still on screen at `now`. */
export function isRevealShowing(until: number, now: number): boolean {
  return now < until;
}

export function keyProblemText(problem: CredentialKeyProblem): string {
  return problem === "missing"
    ? "Saving is off: AI_CREDENTIALS_KEY is not set. Credentials from the environment still work."
    : "Saving is off: AI_CREDENTIALS_KEY is shorter than 32 characters. Credentials from the environment still work.";
}

export function credentialErrorText(error: string, reason?: string): string {
  switch (error) {
    case "step_up_needed":
      return "Unlock sensitive AI actions first.";
    case "not_allowed":
      return "You cannot do that.";
    case "key_unavailable":
      return reason === "short" ? keyProblemText("short") : keyProblemText("missing");
    case "incomplete":
      return "Enter the whole set: every field, because saved values are never reused.";
    case "secrets_needed":
      return "Changing an address needs every secret field re-entered.";
    case "too_short":
      return "A key looks too short. Check it and try again.";
    case "address_refused":
      return "The address must use https and a public host.";
    case "subscription_token":
      return SUBSCRIPTION_TOKEN_REASON;
    case "typed_mismatch":
      return "That is not the typed name. Type the provider's name exactly.";
    case "not_saved":
      return "Nothing is saved for this provider.";
    case "unreadable":
      return "The saved credential could not be opened with the current key.";
    case "unknown_provider":
      return "That provider is not known.";
    default:
      return "Something went wrong. Please try again.";
  }
}

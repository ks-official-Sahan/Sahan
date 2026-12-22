import { looksLikeLeak } from "@sahan-sac/ai-core/guard";
import { extractContact } from "@sahan-sac/chat-kit/lead";

// "2019-2024" has as many digits as a phone number. Only a range that stands alone is skipped.
const YEAR_RANGE = /(?<![\d+)][ .-]?)\b(?:19|20)\d{2} ?[-–] ?(?:19|20)\d{2}\b(?![ .-]?\d)/g;

/**
 * What a text holds that must not become public, in words for the person who
 * wrote it. Null when nothing was found. Never repeats the match itself.
 */
export function privateDetailIn(text: string): string | null {
  if (looksLikeLeak(text)) return "a secret key or token";
  const { email, phone } = extractContact(text.replace(YEAR_RANGE, " | "));
  if (email) return "an email address";
  return phone ? "a phone number" : null;
}

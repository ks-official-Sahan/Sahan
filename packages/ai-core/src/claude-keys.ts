// The two Claude API key entries (ticket #151). Pure: no environment reads, no I/O.
// A Claude subscription token is not an API key: it is refused on save and when it
// comes from the environment, and it is never sent.

/** The official Anthropic address. The second key always uses it; the first uses ANTHROPIC_BASE_URL when set. */
export const CLAUDE_API_URL = "https://api.anthropic.com";

/** Provider id to the environment variable that holds its key. The first key keeps its name. */
export const CLAUDE_KEY_PROVIDERS: Readonly<Record<string, string>> = { anthropic: "ANTHROPIC_API_KEY", "anthropic-2": "ANTHROPIC_API_KEY_2" };

export function isClaudeKeyProvider(id: string): boolean {
  return Object.hasOwn(CLAUDE_KEY_PROVIDERS, id);
}

/** Shown on the page and as the save error. It never names or echoes the value. */
export const SUBSCRIPTION_TOKEN_REASON = "Subscription tokens are for Claude's own apps. Use an API key from the Claude Console.";

/** The reason a value is refused as a Claude API key, or null. Trims first so a leading space does not bypass the rule. */
export function refusedClaudeKey(value: string | undefined): string | null {
  return /^sk-ant-oat/i.test(value?.trim() ?? "") ? SUBSCRIPTION_TOKEN_REASON : null;
}

/** The variable names still missing for a Claude entry: unset, or a refused subscription token. */
export function claudeKeyMissing(value: string | undefined, variable: string): string[] {
  return !value?.trim() || refusedClaudeKey(value) ? [variable] : [];
}

/** The refusal for a Claude entry's key in an environment, or null (always null for other providers). */
export function claudeEnvRefusal(providerId: string, env: object): string | null {
  if (!isClaudeKeyProvider(providerId)) return null;
  return refusedClaudeKey((env as Record<string, string | undefined>)[CLAUDE_KEY_PROVIDERS[providerId]!]);
}

// What the Playground's page and its server code both use. Small on purpose: the browser loads it.

/** How many earlier messages go with a question, as in the live chat (app/api/chat/route.ts). */
export const HISTORY_TURNS = 10;

export interface RunCost {
  /** The first model of the Chain; a later one answers when it fails. */
  model: string;
  /** The most one question should cost with it, in millionths of a dollar. Null: its price is not known. */
  maxMicros: number | null;
}

/** An upper estimate: every character the prompt may hold, and the longest reply. About 4 characters make a token. */
export function maxCostMicros(price: { input: number; output: number } | null, promptChars: number, maxReplyTokens: number): number | null {
  return price && Math.ceil((promptChars / 4) * price.input + maxReplyTokens * price.output);
}

/** What `count` questions will cost, said before they are sent. */
export function costText(cost: RunCost, count: number): string {
  const requests = count === 1 ? "1 AI request" : `${count} AI requests`;
  const price =
    cost.maxMicros === null
      ? "price not known"
      : cost.maxMicros === 0
        ? "free"
        : `at most about $${Math.max((cost.maxMicros * count) / 1_000_000, 0.0001).toFixed(4)}`;
  return `${requests} to ${cost.model}: ${price}.`;
}

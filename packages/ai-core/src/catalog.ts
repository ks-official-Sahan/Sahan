import { CLAUDE_EFFORTS, type Effort } from "./models";

// The built-in model list per provider, with efforts and prices, and the pure merge
// with a provider's live list (spec 4.5, #138). No I/O: the app reads the live list
// and passes it in. A price is USD per million tokens; null means unknown, never 0.

export interface ModelPrice {
  input: number;
  output: number;
}

export interface BuiltInModel {
  id: string;
  label: string;
  efforts: readonly Effort[];
  /** Null when the price is not recorded (shown as "Unknown"). */
  price: ModelPrice | null;
  /** The date the price was checked (YYYY-MM-DD). Null when there is no price. */
  checkedAt: string | null;
}

/** Anthropic first-party rates, from the claude-api reference table cached 2026-12-10. */
const CLAUDE_CHECKED = "2026-12-10";
const CLAUDE_PRICES: Readonly<Record<string, { label: string; price: ModelPrice }>> = {
  "claude-fable-5-2": { label: "Claude Fable 5.2", price: { input: 8, output: 40 } },
  "claude-fable-5-1": { label: "Claude Fable 5.1", price: { input: 10, output: 50 } },
  "claude-fable-5": { label: "Claude Fable 5", price: { input: 10, output: 50 } },
  "claude-opus-5-6": { label: "Claude Opus 5.6", price: { input: 4, output: 20 } },
  "claude-opus-5-5": { label: "Claude Opus 5.5", price: { input: 4, output: 20 } },
  "claude-opus-5": { label: "Claude Opus 5", price: { input: 5, output: 25 } },
  "claude-opus-4-8": { label: "Claude Opus 4.8", price: { input: 5, output: 25 } },
  "claude-opus-4-7": { label: "Claude Opus 4.7", price: { input: 5, output: 25 } },
  "claude-opus-4-6": { label: "Claude Opus 4.6", price: { input: 5, output: 25 } },
  "claude-sonnet-5-6": { label: "Claude Sonnet 5.6", price: { input: 2, output: 10 } },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5", price: { input: 2, output: 10 } },
  "claude-sonnet-5": { label: "Claude Sonnet 5", price: { input: 2, output: 10 } },
  "claude-sonnet-4-6": { label: "Claude Sonnet 4.6", price: { input: 3, output: 15 } },
  "claude-haiku-5-5": { label: "Claude Haiku 5.5", price: { input: 0.1, output: 0.5 } },
};

/** Free tiers verified 2026-09-26 (models.ts): price 0 means the free tier, not "no charge ever". */
const FREE_CHECKED = "2026-09-26";

const CATALOG: Readonly<Record<string, readonly BuiltInModel[]>> = {
  anthropic: Object.entries(CLAUDE_PRICES).map(([id, { label, price }]) => ({
    id,
    label,
    efforts: CLAUDE_EFFORTS[id] ?? [],
    price,
    checkedAt: CLAUDE_CHECKED,
  })),
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", efforts: [], price: { input: 0, output: 0 }, checkedAt: FREE_CHECKED },
    { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", efforts: [], price: { input: 0, output: 0 }, checkedAt: FREE_CHECKED },
  ],
  nvidia: [
    { id: "nvidia/nemotron-3-super-120b-a12b", label: "Nemotron 3 Super 120B", efforts: [], price: { input: 0, output: 0 }, checkedAt: FREE_CHECKED },
  ],
  // Pay-as-you-go: no price recorded in the repository, so it stays unknown.
  vertex: [{ id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Vertex)", efforts: [], price: null, checkedAt: null }],
};

/** The built-in list for a provider; empty when the repository records none. */
export function builtInModels(providerId: string): readonly BuiltInModel[] {
  return CATALOG[providerId] ?? [];
}

/** The price a cost estimate uses: a developer's change wins, then the built-in price, else null (unknown). */
export function resolvePrice(changed: ModelPrice | undefined, builtIn: BuiltInModel | undefined): ModelPrice | null {
  return changed ?? builtIn?.price ?? null;
}

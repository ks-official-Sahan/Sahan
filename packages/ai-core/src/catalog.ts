import { CLAUDE_EFFORTS, type Effort } from "./models";

// The built-in model list per provider, with efforts and prices (#138, spec 4.5).
// No I/O. A price is USD per million tokens; null means unknown, never 0. Prices are
// taken only from an official page the owner read; the rest stay unknown.

export interface ModelPrice {
  input: number;
  output: number;
}

export interface BuiltInModel {
  id: string;
  label: string;
  /** Null when the efforts are not recorded (shown as unknown). An empty list means no effort setting. */
  efforts: readonly Effort[] | null;
  /** Null when the price is not recorded. */
  price: ModelPrice | null;
  /** The date the price was checked (YYYY-MM-DD). Null when there is no price. */
  checkedAt: string | null;
  /** A free tier: the price is 0 only while the provider's free quota applies. Paid use makes it unknown. */
  freeTier: boolean;
  /** A condition of the price shown next to the model, such as a token threshold. */
  note: string | null;
}

/** Keys that would change an object's prototype when written; refused as model ids. */
const UNSAFE_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);
const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,120}$/;

/** A model id that can be used as a key in a stored record. */
export function isSafeModelId(id: string): boolean {
  return MODEL_ID.test(id) && !UNSAFE_KEYS.has(id);
}

/** Reads a record only for its own keys, so "constructor" or "__proto__" never reach the prototype. */
export function ownValue<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

const UNKNOWN_EFFORTS = null;
const NO_EFFORT: readonly Effort[] = [];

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
  "claude-haiku-4-5-20251001": { label: "Claude Haiku 4.5", price: { input: 1, output: 5 } },
};
const HAIKU_LONG_CONTEXT = "Price for prompts up to 100K tokens. Beyond 100K: $0.50 in / $2.50 out per million tokens.";

/** Free tiers verified 2026-09-26 (models.ts). Paid use of the same key is billed, so the price is unknown then. */
const FREE_CHECKED = "2026-09-26";
const ZERO: ModelPrice = { input: 0, output: 0 };

const claude = (id: string): BuiltInModel => {
  const known = CLAUDE_PRICES[id]!;
  return {
    id,
    label: known.label,
    efforts: CLAUDE_EFFORTS[id] ?? NO_EFFORT,
    price: known.price,
    checkedAt: CLAUDE_CHECKED,
    freeTier: false,
    note: id === "claude-haiku-5-5" ? HAIKU_LONG_CONTEXT : null,
  };
};

/** A model whose price and efforts are not recorded in the repository. */
const unknown = (id: string, label = id): BuiltInModel => ({ id, label, efforts: UNKNOWN_EFFORTS, price: null, checkedAt: null, freeTier: false, note: null });

const freeTier = (id: string, label: string): BuiltInModel => ({ id, label, efforts: NO_EFFORT, price: ZERO, checkedAt: FREE_CHECKED, freeTier: true, note: null });

/** Prices read on Mistral's own pages. */
const MISTRAL_CHECKED = "2026-12-26";

const CLAUDE_MODELS = Object.keys(CLAUDE_PRICES).map(claude);

const CATALOG: Readonly<Record<string, readonly BuiltInModel[]>> = {
  anthropic: CLAUDE_MODELS,
  "anthropic-2": CLAUDE_MODELS,
  gemini: [freeTier("gemini-2.5-flash", "Gemini 2.5 Flash"), freeTier("gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite")],
  nvidia: [freeTier("nvidia/nemotron-3-super-120b-a12b", "Nemotron 3 Super 120B")],
  openrouter: [freeTier("nvidia/nemotron-3-super-120b-a12b:free", "Nemotron 3 Super 120B (free)")],
  // Pay-as-you-go: no price recorded in the repository, so it stays unknown.
  vertex: [{ ...unknown("gemini-2.5-flash", "Gemini 2.5 Flash (Vertex)"), efforts: NO_EFFORT }],
  openai: [unknown("gpt-5-mini"), unknown("gpt-5-nano")],
  groq: [unknown("openai/gpt-oss-120b"), unknown("openai/gpt-oss-20b")],
  mistral: [
    { ...unknown("mistral-large-4-0", "Mistral Large 4"), price: { input: 0.7, output: 2.1 }, checkedAt: MISTRAL_CHECKED },
    { ...unknown("mistral-small-latest", "Mistral Small 4"), price: { input: 0.15, output: 0.6 }, checkedAt: MISTRAL_CHECKED },
    unknown("mistral-medium-latest"),
  ],
  cloudflare: [unknown("@cf/openai/gpt-oss-120b"), unknown("@cf/openai/gpt-oss-20b")],
  deepseek: [unknown("deepseek-chat")],
  xai: [unknown("grok-3-mini")],
  perplexity: [unknown("sonar")],
  omniroute: [unknown("auto/best-free", "OmniRoute best free")],
};

/** The built-in list for a provider; empty when the repository records none. */
export function builtInModels(providerId: string): readonly BuiltInModel[] {
  return ownValue(CATALOG, providerId) ?? [];
}

/**
 * The price a cost estimate uses: a developer's change wins; then the built-in price,
 * except a free tier when paid use is allowed for the provider (then unknown); else null.
 */
export function resolvePrice(changed: ModelPrice | undefined, builtIn: BuiltInModel | undefined, paidUse = false): ModelPrice | null {
  if (changed) return changed;
  // A ":free" id is free on any account; other free tiers are billed once paid use is on.
  if (builtIn?.freeTier && paidUse && !builtIn.id.endsWith(":free")) return null;
  return builtIn?.price ?? null;
}

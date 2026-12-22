import type { ModelPrice } from "@sahan-sac/ai-core/catalog";

// Prices as text for the Providers models page (#138). Small prices keep their
// digits: the price field takes four decimals, so 0.0375 is shown as 0.0375.

/** One price in USD per million tokens: at least two decimals, up to four, never rounded to a value the admin did not enter. */
export function usdPerMillion(value: number): string {
  const fixed = value.toFixed(4).replace(/0+$/, "");
  const [whole, fraction = ""] = fixed.split(".");
  return `$${whole}.${fraction.padEnd(2, "0")}`;
}

export function priceText(price: ModelPrice | null, freeTier = false, changed = false): string {
  if (price === null) return "Unknown";
  if (freeTier && !changed && price.input === 0 && price.output === 0) return "Free tier";
  return `${usdPerMillion(price.input)} in / ${usdPerMillion(price.output)} out`;
}

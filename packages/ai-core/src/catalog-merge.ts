import { ownValue, resolvePrice, type BuiltInModel, type ModelPrice } from "./catalog";
import type { Effort } from "./models";

// The pure merge of a provider's live model list with its built-in list (#138).
// A live model we do not know is selectable with its price unknown, never free.
// A built-in model missing from the live list is kept and marked, not deleted.

export type ModelStatus = "listed" | "new" | "not_offered_now" | "built_in";

export interface CatalogModel {
  id: string;
  label: string;
  /** Null when the efforts are unknown (a live model we do not know). An empty list means no effort setting. */
  efforts: readonly Effort[] | null;
  price: ModelPrice | null;
  /** The built-in price, before any change. Null when none is recorded. */
  builtInPrice: ModelPrice | null;
  priceSource: "built_in" | "changed" | "unknown";
  checkedAt: string | null;
  freeTier: boolean;
  note: string | null;
  status: ModelStatus;
}

/** One model of a live list: its id, and a label from the provider when it has one (else the id). */
export interface LiveModel {
  id: string;
  label: string;
}

export interface MergeInput {
  builtIn: readonly BuiltInModel[];
  /** Null when there is no live list to merge (not fetched, failed, or the provider has none). */
  live: readonly LiveModel[] | null;
  /** A developer's price changes, by model id. */
  changed: Readonly<Record<string, ModelPrice>>;
  /** Paid use is allowed for this provider, so a free tier has no known price. */
  paidUse: boolean;
}

function uniqueById(models: readonly LiveModel[]): LiveModel[] {
  const seen = new Map<string, LiveModel>();
  for (const model of models) if (!seen.has(model.id)) seen.set(model.id, model);
  return [...seen.values()];
}

export function mergeModels({ builtIn, live, changed, paidUse }: MergeInput): CatalogModel[] {
  const describe = (id: string, base: BuiltInModel | undefined): Omit<CatalogModel, "id" | "label" | "efforts" | "status"> => {
    const override = ownValue(changed, id);
    const price = resolvePrice(override, base, paidUse);
    const priceSource: CatalogModel["priceSource"] = override ? "changed" : price ? "built_in" : "unknown";
    return {
      price,
      builtInPrice: base?.price ?? null,
      priceSource,
      checkedAt: priceSource === "built_in" ? (base?.checkedAt ?? null) : null,
      freeTier: base?.freeTier ?? false,
      note: base?.note ?? null,
    };
  };

  if (live === null) {
    return builtIn.map((model) => ({ id: model.id, label: model.label, efforts: model.efforts, status: "built_in", ...describe(model.id, model) }));
  }

  const offered = new Set(live.map((model) => model.id));
  const known = new Set(builtIn.map((model) => model.id));
  const listed = builtIn.map((model): CatalogModel => ({
    id: model.id,
    label: model.label,
    efforts: model.efforts,
    status: offered.has(model.id) ? "listed" : "not_offered_now",
    ...describe(model.id, model),
  }));
  const added = uniqueById(live)
    .filter((model) => !known.has(model.id))
    .map((model): CatalogModel => ({ id: model.id, label: model.label, efforts: null, status: "new", ...describe(model.id, undefined) }));
  return [...listed, ...added];
}

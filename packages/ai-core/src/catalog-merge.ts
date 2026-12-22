import type { BuiltInModel, ModelPrice } from "./catalog";
import type { Effort } from "./models";

// The pure merge of a provider's live model list with its built-in list (#138).
// A live model we do not know is selectable with its price unknown, never free.
// A built-in model missing from the live list is kept and marked, not deleted.

export type ModelStatus = "listed" | "new" | "not_offered_now" | "built_in";

export interface CatalogModel {
  id: string;
  label: string;
  efforts: readonly Effort[];
  price: ModelPrice | null;
  priceSource: "built_in" | "changed" | "unknown";
  checkedAt: string | null;
  status: ModelStatus;
}

export interface MergeInput {
  builtIn: readonly BuiltInModel[];
  /** Null when there is no live list (not fetched, failed, or the provider has none). */
  live: readonly string[] | null;
  /** A developer's price changes, by model id. */
  changed: Readonly<Record<string, ModelPrice>>;
}

export function mergeModels({ builtIn, live, changed }: MergeInput): CatalogModel[] {
  const priceFor = (id: string, base: BuiltInModel | undefined): Pick<CatalogModel, "price" | "priceSource" | "checkedAt"> => {
    const override = changed[id];
    if (override) return { price: override, priceSource: "changed", checkedAt: base?.checkedAt ?? null };
    if (base?.price) return { price: base.price, priceSource: "built_in", checkedAt: base.checkedAt };
    return { price: null, priceSource: "unknown", checkedAt: null };
  };

  if (live === null) {
    return builtIn.map((model) => ({ id: model.id, label: model.label, efforts: model.efforts, status: "built_in", ...priceFor(model.id, model) }));
  }

  const offered = new Set(live);
  const known = new Set(builtIn.map((model) => model.id));
  const listed = builtIn.map((model): CatalogModel => ({
    id: model.id,
    label: model.label,
    efforts: model.efforts,
    status: offered.has(model.id) ? "listed" : "not_offered_now",
    ...priceFor(model.id, model),
  }));
  const added = [...offered]
    .filter((id) => !known.has(id))
    .map((id): CatalogModel => ({ id, label: id, efforts: [], status: "new", ...priceFor(id, undefined) }));
  return [...listed, ...added];
}

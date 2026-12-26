"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { setModelPriceAction } from "@/lib/actions/ai-prices";
import type { CatalogModel } from "@sahan-sac/ai-core/catalog-merge";
import { toast } from "@/lib/admin/toast";
import { priceText } from "@/lib/ai/admin/prices-format";
import { buttonVariants, fieldClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { useStepUp } from "./use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// The model list of one provider with its efforts and prices (#138). Everyone who can
// see the page reads it; only a developer (canEdit) changes a price, after the MFA
// window and a confirmation that names the model and both prices.

const STATUS_TEXT: Record<CatalogModel["status"], string> = {
  listed: "Offered now",
  new: "New: not in the built-in list, price unknown",
  not_offered_now: "Not offered now",
  built_in: "Built-in list",
};

const ERRORS: Record<string, string> = {
  invalid: "Enter a price from 0 to 1000 dollars per million tokens.",
  invalid_price: "Enter a price from 0 to 1000 dollars per million tokens.",
  invalid_model: "That model id is not allowed.",
  stale: "Someone else changed this. Review their change first.",
  unknown_provider: "That provider is not known.",
  unreadable: "The saved AI setup could not be read, so nothing was changed.",
  not_allowed: "You do not have permission to do that.",
  unexpected: "Something went wrong. Please try again.",
};

function effortText(efforts: CatalogModel["efforts"]): string {
  if (efforts === null) return "Effort support unknown";
  return efforts.length ? efforts.join(", ") : "No effort setting";
}

function sourceText(model: CatalogModel): string {
  if (model.priceSource === "changed") return "Changed by a developer";
  if (model.priceSource === "unknown" || !model.checkedAt) return "";
  return `Checked ${model.checkedAt}`;
}

/** The price a model shows as text, with a free tier named as such. */
function modelPriceText(model: CatalogModel): string {
  return priceText(model.price, model.freeTier && model.priceSource !== "changed");
}

export default function ModelPrices({
  providerId,
  models,
  version,
  canEdit,
  stepUp,
}: {
  providerId: string;
  models: CatalogModel[];
  version: number;
  canEdit: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [editing, setEditing] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  async function save(model: CatalogModel, price: { input: number; output: number } | null) {
    const change = price
      ? `Change the price of ${model.label} (${model.id}) from ${modelPriceText(model)} to ${priceText(price)} per million tokens? Later cost estimates use the new price. Rows already logged do not change.`
      : `Use the built-in price for ${model.label} (${model.id}) again${model.builtInPrice ? `: ${priceText(model.builtInPrice, model.freeTier)}` : ", which is not recorded: its price becomes unknown"}. Later cost estimates use it. Rows already logged do not change.`;
    if (!(await confirmAction(change, "Save price"))) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await step.run(() => setModelPriceAction({ providerId, model: model.id, price, expectedVersion: version }));
      if (result.ok) {
        if (result.changed) toast.success(`Price saved for ${model.label}.`);
        setEditing(null);
        router.refresh();
        return;
      }
      if (result.error === "step_up_cancelled") return;
      setNotice(ERRORS[result.error] ?? ERRORS.unexpected);
      if (result.error === "stale") router.refresh();
    } catch {
      setNotice(ERRORS.unexpected);
    } finally {
      setBusy(false);
    }
  }

  function startEditing(model: CatalogModel) {
    setEditing(model.id);
    setInput(model.price ? String(model.price.input) : "");
    setOutput(model.price ? String(model.price.output) : "");
    setNotice(null);
  }

  return (
    <div className="space-y-4">
      {models.length === 0 ? <p className="text-sm text-muted-foreground">No built-in models are recorded for this provider.</p> : null}
      <div className="relative -mx-3 overflow-x-auto overscroll-x-contain">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Models of this provider with their status, efforts and prices</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={thClass}>Model</th>
              <th scope="col" className={`${thClass} hidden s768:table-cell`}>Status</th>
              <th scope="col" className={`${thClass} hidden s768:table-cell`}>Effort</th>
              <th scope="col" className={thClass}>Price per million tokens</th>
              {canEdit ? <th scope="col" className={thClass}><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {models.map((model) => {
              const isEditing = editing === model.id;
              return (
                <tr key={model.id}>
                  {isEditing ? (
                    // One cell across the row, so the fields have room on a phone too.
                    <td colSpan={5} className={`${tdClass} space-y-4`}>
                      <div className="font-semibold">{model.label}</div>
                      {model.id === model.label ? null : <div className="break-all font-mono text-xs text-muted-foreground">{model.id}</div>}
                      <form
                        id={`${formId}-${model.id}`}
                        className="flex flex-wrap items-end gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const next = { input: Number(input), output: Number(output) };
                          if (input.trim() === "" || output.trim() === "" || !Number.isFinite(next.input) || !Number.isFinite(next.output) || next.input < 0 || next.output < 0) {
                            setNotice(ERRORS.invalid);
                            return;
                          }
                          void save(model, next);
                        }}
                      >
                        <label className="space-y-1 text-xs">
                          <span className="block font-semibold">Input, $ per million tokens</span>
                          <input className={`${fieldClass} w-40`} type="number" inputMode="decimal" min={0} max={1000} step="0.0001" value={input} onChange={(event) => setInput(event.target.value)} />
                        </label>
                        <label className="space-y-1 text-xs">
                          <span className="block font-semibold">Output, $ per million tokens</span>
                          <input className={`${fieldClass} w-40`} type="number" inputMode="decimal" min={0} max={1000} step="0.0001" value={output} onChange={(event) => setOutput(event.target.value)} />
                        </label>
                        <button type="submit" className={buttonVariants.small} disabled={busy}>
                          Save price
                        </button>
                        <button type="button" className={buttonVariants.small} onClick={() => setEditing(null)} disabled={busy}>
                          Cancel
                        </button>
                      </form>
                    </td>
                  ) : (
                    <>
                      <td className={tdClass}>
                        <div className="font-semibold">{model.label}</div>
                        {model.id === model.label ? null : <div className="break-all font-mono text-xs text-muted-foreground">{model.id}</div>}
                        {/* Columns hidden on small screens are folded in here instead. */}
                        <div className="mt-1 text-xs text-muted-foreground s768:hidden">
                          {STATUS_TEXT[model.status]}. {effortText(model.efforts)}
                        </div>
                      </td>
                      <td className={`${tdClass} hidden s768:table-cell`}>{STATUS_TEXT[model.status]}</td>
                      <td className={`${tdClass} hidden s768:table-cell`}>{effortText(model.efforts)}</td>
                      <td className={tdClass}>
                        <div className="tabular-nums">{modelPriceText(model)}</div>
                        {sourceText(model) ? <div className="text-xs text-muted-foreground">{sourceText(model)}</div> : null}
                        {model.note ? <div className="text-xs text-muted-foreground">{model.note}</div> : null}
                      </td>
                      {canEdit ? (
                        <td className={tdClass}>
                          <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={buttonVariants.small} onClick={() => startEditing(model)} disabled={busy}>
                              Edit price
                            </button>
                            {model.priceSource === "changed" ? (
                              <button type="button" className={buttonVariants.small} onClick={() => save(model, null)} disabled={busy}>
                                Use built-in price
                              </button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
      {step.notice ? (
        <p role="alert" className="text-sm text-destructive">
          {step.notice}
        </p>
      ) : null}
      {step.dialog}
    </div>
  );
}

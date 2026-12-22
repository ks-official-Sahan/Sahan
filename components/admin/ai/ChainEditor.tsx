"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";

import type { AiConfig, ChainSkip } from "@sahan-sac/ai-core/config";
import { startingPaid, type ChainFacts, type ChainItem } from "@sahan-sac/ai-core/chain";
import type { Effort, TextPurpose } from "@sahan-sac/ai-core/models";

import { saveMainChainAction } from "@/lib/actions/ai-chains";
import { previewChains, SKIP_REASON_TEXT } from "@/lib/ai/admin/chain-preview";
import { toast } from "@/lib/admin/toast";
import { Button } from "@/components/admin/ui/button";
import { useStepUp } from "./use-step-up";

// The Main chain editor (ticket #140). A row is one provider model with its effort. Rows move by
// drag, by the Up/Down buttons, or with Alt+Arrow on a focused row; each move is announced in one
// live region and focus stays on the moved row's control. Saving opens a review: the order each
// purpose would use, and the paid models that would start running (the server must see them confirmed).

type Row = { key: number; provider: string; model: string; effort?: Effort };
export interface RunningEntry {
  group: string;
  model: string | null;
  paid?: boolean;
}
export interface ChainEditorProps {
  initial: ChainItem[];
  /** "saved": the Main chain as saved. "default": the Default chain, not saved yet (a starting point). */
  source: "saved" | "default";
  facts: ChainFacts;
  config: AiConfig;
  /** The entries each purpose runs now, from the same resolver the requests use. */
  running: Record<TextPurpose, RunningEntry[]>;
  version: number;
  canManage: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

const PURPOSES: Array<{ id: TextPurpose; label: string }> = [
  { id: "blog", label: "Blog" },
  { id: "chat", label: "Chat" },
];

function toItems(rows: Row[]): ChainItem[] {
  return rows.map((row) => (row.effort ? { provider: row.provider, model: row.model, effort: row.effort } : { provider: row.provider, model: row.model }));
}

export default function ChainEditor({ initial, source, facts, config, running, version, canManage, stepUp }: ChainEditorProps) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const id = useId();
  // Keys are never reused, so a moved row keeps its identity; new rows take the next one.
  const nextKey = useRef(initial.length);
  const makeRows = (items: ChainItem[]): Row[] => items.map((item) => ({ key: nextKey.current++, ...item }));
  const [rows, setRows] = useState<Row[]>(() => initial.map((item, key) => ({ key, ...item })));
  const [saved, setSaved] = useState<ChainItem[]>(initial);
  const [announce, setAnnounce] = useState("");
  // Where focus goes after the next render: the moved row's control.
  const focusAfter = useRef<{ key: number; action: string } | null>(null);
  const [dragKey, setDragKey] = useState<number | null>(null);
  const [adding, setAdding] = useState("");
  const [review, setReview] = useState<{ starting: string[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);

  const modelOf = (provider: string, model: string) => facts.providers.find((each) => each.id === provider)?.models.find((each) => each.id === model);
  const labelOf = (provider: string, model: string) => modelOf(provider, model)?.label ?? model;
  const items = toItems(rows);
  const changed = JSON.stringify(items) !== JSON.stringify(saved);
  const previews = previewChains(facts, config, items);

  const skipText = (group: string, model: string): string =>
    PURPOSES.flatMap((purpose) => {
      const skip = previews[purpose.id].skipped.find((each: ChainSkip) => each.provider === group && each.model === model);
      return skip ? [`${purpose.label}: ${SKIP_REASON_TEXT[skip.reason]}`] : [];
    }).join(" · ");

  // Focus stays on the control of the row that moved.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const control = (action: string) => list.current?.querySelector<HTMLButtonElement>(`[data-row="${target.key}"] [data-action="${action}"]`);
    const used = control(target.action);
    // At the top or bottom the used button is disabled and cannot hold focus: use its opposite.
    (used?.disabled ? control(target.action === "up" ? "down" : "up") : used)?.focus();
  }, [rows]);

  function move(from: number, to: number, action: string) {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    setRows(next);
    setNotice(null);
    setReview(null);
    focusAfter.current = { key: moved!.key, action };
    setAnnounce(`${labelOf(moved!.provider, moved!.model)} moved to position ${to + 1} of ${next.length}.`);
  }

  function onRowKey(event: KeyboardEvent<HTMLLIElement>, index: number) {
    if (!canManage || !event.altKey) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const up = event.key === "ArrowUp";
      move(index, index + (up ? -1 : 1), up ? "up" : "down");
    }
  }

  function remove(index: number) {
    const row = rows[index]!;
    const next = rows.filter((_, i) => i !== index);
    setRows(next);
    setReview(null);
    setAnnounce(`${labelOf(row.provider, row.model)} removed. ${next.length} ${next.length === 1 ? "model" : "models"} left.`);
  }

  function add() {
    if (!adding) return;
    const [provider, model] = adding.split("\u0000") as [string, string];
    const next = [...rows, { key: nextKey.current++, provider, model }];
    setRows(next);
    setReview(null);
    setAdding("");
    setAnnounce(`${labelOf(provider, model)} added at position ${next.length} of ${next.length}.`);
  }

  function setEffort(index: number, effort: string) {
    setRows(rows.map((row, i) => (i === index ? { key: row.key, provider: row.provider, model: row.model, ...(effort ? { effort: effort as Effort } : {}) } : row)));
    setReview(null);
  }

  // The paid models a save would start running, per purpose, from the same resolver's entries.
  function startingNow(): string[] {
    const names = new Set<string>();
    for (const purpose of PURPOSES) {
      for (const name of startingPaid(running[purpose.id], previews[purpose.id].entries)) names.add(name);
    }
    return [...names].sort();
  }

  async function save(confirmed: string[]) {
    setPending(true);
    setNotice(null);
    try {
      const result = await step.run(() => saveMainChainAction({ items, expectedVersion: version, confirmed }));
      if (result.ok) {
        setSaved(items);
        setReview(null);
        toast.success(result.changed ? "Main chain saved." : "No change to save.");
        router.refresh();
        return;
      }
      if (result.error === "confirmation_required") {
        setReview({ starting: result.starting });
        setNotice("The paid models that would start running changed. Review them again.");
        return;
      }
      if (result.error === "stale") {
        setNotice("Someone else changed this. Review their change first.");
        router.refresh();
        return;
      }
      setNotice(
        result.error === "unknown_model" || result.error === "unknown_provider"
          ? "A model in the list is not offered now. Remove it and save again."
          : "The chain could not be saved. Check the models and try again.",
      );
    } catch {
      setNotice("The chain could not be saved. Try again.");
    } finally {
      setPending(false);
    }
  }

  const addable = facts.providers.flatMap((provider) =>
    provider.models
      .filter((model) => model.known && !rows.some((row) => row.provider === provider.id && row.model === model.id))
      .map((model) => ({ value: `${provider.id}\u0000${model.id}`, text: `${provider.label}: ${model.label}` })),
  );
  const disabled = !canManage || pending || step.busy;

  return (
    <div className="space-y-6">
      <p className="text-sm font-medium">{source === "saved" ? "Main chain" : "Default chain (not saved yet). Edit it to start your Main chain."}</p>
      {!canManage ? <p className="text-sm text-muted-foreground">Read only. Changing the chain needs the manage AI permission.</p> : null}

      <ol ref={list} aria-label="Models in order" className="space-y-2">
        {rows.length === 0 ? <li className="text-sm text-muted-foreground">No models. Add one to save a chain.</li> : null}
        {rows.map((row, index) => {
          const name = labelOf(row.provider, row.model);
          const model = modelOf(row.provider, row.model);
          const reason = skipText(row.provider, row.model);
          return (
            <li
              key={row.key}
              data-row={row.key}
              draggable={canManage && !disabled}
              onDragStart={() => setDragKey(row.key)}
              onDragOver={(event) => {
                if (dragKey !== null) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                const from = rows.findIndex((each) => each.key === dragKey);
                setDragKey(null);
                if (from >= 0) move(from, index, "up");
              }}
              onDragEnd={() => setDragKey(null)}
              onKeyDown={(event) => onRowKey(event, index)}
              className="space-y-2 rounded-lg border border-border p-3"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="w-6 text-sm font-semibold tabular-nums" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="text-sm text-muted-foreground">{facts.providers.find((each) => each.id === row.provider)?.label ?? row.provider}</span>
                <span className="text-sm font-medium">{name}</span>
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" data-action="up" disabled={disabled || index === 0} onClick={() => move(index, index - 1, "up")} aria-label={`Move ${name} up`} className="min-h-6 min-w-6">
                    Up
                  </Button>
                  <Button type="button" variant="outline" size="sm" data-action="down" disabled={disabled || index === rows.length - 1} onClick={() => move(index, index + 1, "down")} aria-label={`Move ${name} down`} className="min-h-6 min-w-6">
                    Down
                  </Button>
                  <Button type="button" variant="ghost" size="sm" data-action="remove" disabled={disabled} onClick={() => remove(index)} aria-label={`Remove ${name}`} className="min-h-6 min-w-6">
                    Remove
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-9 text-sm">
                {model?.efforts && model.efforts.length > 0 ? (
                  <label className="flex items-center gap-2">
                    <span>Effort</span>
                    <select value={row.effort ?? ""} disabled={disabled} onChange={(event) => setEffort(index, event.target.value)} aria-label={`Effort for ${name}`} className="min-h-6 rounded-md border border-input bg-background px-2">
                      <option value="">Not set</option>
                      {model.efforts.map((effort) => (
                        <option key={effort} value={effort}>
                          {effort}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {reason ? <span className="text-muted-foreground">Skipped, {reason}</span> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {canManage ? (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm">
            <span>Model to add</span>
            <select value={adding} onChange={(event) => setAdding(event.target.value)} disabled={disabled} className="min-h-6 max-w-full rounded-md border border-input bg-background px-2">
              <option value="">Choose a model</option>
              {addable.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.text}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" variant="outline" onClick={add} disabled={disabled || !adding}>
            Add model
          </Button>
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-base font-semibold">Order for each purpose</h3>
        {PURPOSES.map((purpose) => (
          <p key={purpose.id} className="text-sm">
            <span className="font-medium">{purpose.label}: </span>
            {previews[purpose.id].entries.length ? previews[purpose.id].entries.map((entry) => entry.name).join(", ") : "No provider answers this purpose."}
          </p>
        ))}
      </div>

      {canManage ? (
        <div className="flex flex-wrap gap-3">
          {review ? null : (
            <Button type="button" onClick={() => setReview({ starting: startingNow() })} disabled={disabled || !changed || rows.length === 0}>
              Review and save
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setRows(makeRows(saved));
              setReview(null);
              setNotice(null);
              setAnnounce("Changes discarded.");
            }}
            disabled={disabled || !changed}
          >
            Discard changes
          </Button>
        </div>
      ) : null}

      {review ? (
        <section aria-labelledby={`${id}-review`} className="space-y-3 rounded-lg border border-border p-4">
          <h3 id={`${id}-review`} className="text-base font-semibold">
            Review
          </h3>
          <p className="text-sm">{review.starting.length ? `Paid models that would start running: ${review.starting.join(", ")}.` : "No paid model would start running."}</p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => void save(review.starting)} disabled={disabled}>
              Save chain
            </Button>
            <Button type="button" variant="outline" onClick={() => setReview(null)} disabled={disabled}>
              Back
            </Button>
          </div>
        </section>
      ) : null}

      {step.notice}
      {step.dialog}

      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { ChainFacts, ChainItem } from "@sahan-sac/ai-core/chain";
import type { Effort } from "@sahan-sac/ai-core/models";

import Icon from "@/components/icons/Icon";
import MoveButtons from "@/components/admin/ui/MoveButtons";
import { buttonVariants, fieldClass, fieldCompactClass, iconButtonClass } from "@/components/admin/ui/styles";
import type { PolicyField } from "@/lib/ai/admin/policy";
import { cn } from "@/lib/utils";

// One editable list of models in order (ticket #140, reused for the Main list and each custom list,
// ticket #141). A row is one provider model with its effort. Rows move by drag, by the Up/Down
// buttons, or with Alt+Arrow on a focused row; each move is announced in one live region and focus
// stays on the moved row's control. The list reports its items to its parent, which owns the draft and the save.

type Row = { key: number; provider: string; model: string; effort?: Effort };

export interface ChainEditorProps {
  /** "Main chain", "Blog chain" or "Chat chain": names the list and its controls. */
  name: string;
  initial: ChainItem[];
  facts: ChainFacts;
  canManage: boolean;
  disabled: boolean;
  /** Words for the skipped entries of this list (the parent computes them from the same resolver). */
  reasonFor: (provider: string, model: string) => string;
  /** What a developer can allow so the entry is no longer skipped. Empty for anyone else. */
  fixesFor?: (provider: string, model: string) => PolicyField[];
  /** Resolves true when it was saved. */
  onAllow?: (provider: string, field: PolicyField) => Promise<boolean>;
  onChange: (items: ChainItem[]) => void;
}

function toItems(rows: Row[]): ChainItem[] {
  return rows.map((row) => (row.effort ? { provider: row.provider, model: row.model, effort: row.effort } : { provider: row.provider, model: row.model }));
}

export default function ChainEditor({ name, initial, facts, canManage, disabled, reasonFor, fixesFor, onAllow, onChange }: ChainEditorProps) {
  // Keys are never reused, so a moved row keeps its identity; new rows take the next one.
  const nextKey = useRef(initial.length);
  const [rows, setRows] = useState<Row[]>(() => initial.map((item, key) => ({ key, ...item })));
  const [announce, setAnnounce] = useState("");
  // Where focus goes after the next render: the moved row's control.
  const focusAfter = useRef<{ key: number; action: string } | null>(null);
  const [dragKey, setDragKey] = useState<number | null>(null);
  const [adding, setAdding] = useState("");
  const list = useRef<HTMLOListElement>(null);

  const modelOf = (provider: string, model: string) => facts.providers.find((each) => each.id === provider)?.models.find((each) => each.id === model);
  const labelOf = (provider: string, model: string) => modelOf(provider, model)?.label ?? model;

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

  function commit(next: Row[]) {
    setRows(next);
    onChange(toItems(next));
  }

  function move(from: number, to: number, action: string) {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    focusAfter.current = { key: moved!.key, action };
    commit(next);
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
    commit(next);
    setAnnounce(`${labelOf(row.provider, row.model)} removed. ${next.length} ${next.length === 1 ? "model" : "models"} left.`);
  }

  function add() {
    const chosen = addable.find((option) => option.value === adding);
    if (!chosen) return;
    const { provider, model } = chosen;
    const next = [...rows, { key: nextKey.current++, provider, model }];
    commit(next);
    setAdding("");
    setAnnounce(`${labelOf(provider, model)} added at position ${next.length} of ${next.length}.`);
  }

  function setEffort(index: number, effort: string) {
    commit(rows.map((row, i) => (i === index ? { key: row.key, provider: row.provider, model: row.model, ...(effort ? { effort: effort as Effort } : {}) } : row)));
  }

  const addable = facts.providers.flatMap((provider) =>
    provider.models
      .filter((model) => model.known && !rows.some((row) => row.provider === provider.id && row.model === model.id))
      .map((model) => ({ provider: provider.id, model: model.id, value: `${provider.id}/${model.id}`, text: `${provider.label}: ${model.label}` })),
  );

  return (
    <div className="space-y-5">
      <ol ref={list} aria-label={`Models in order: ${name}`} className="divide-y divide-border border-y border-border">
        {rows.length === 0 ? <li className="py-6 text-sm text-muted-foreground">{canManage ? "No models yet. Add the one to try first." : "No models."}</li> : null}
        {rows.map((row, index) => {
          const itemName = labelOf(row.provider, row.model);
          const model = modelOf(row.provider, row.model);
          const reason = reasonFor(row.provider, row.model);
          const hasEffort = Boolean(model?.efforts && model.efforts.length > 0);
          return (
            <li
              key={row.key}
              data-row={row.key}
              tabIndex={-1}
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
              className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 rounded-md py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring", canManage && !disabled && "cursor-grab", dragKey === row.key && "opacity-50")}
            >
              <span aria-hidden="true" className={cn("grid size-7 place-items-center rounded-full border text-xs font-semibold tabular-nums", reason ? "border-dashed border-input text-muted-foreground" : "border-border bg-muted")}>
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{itemName}</p>
                <p className="text-xs text-muted-foreground">{facts.providers.find((each) => each.id === row.provider)?.label ?? row.provider}</p>
              </div>
              {canManage ? (
                <div className="flex">
                  <MoveButtons name={itemName} first={index === 0} last={index === rows.length - 1} disabled={disabled} onMove={(direction) => move(index, index + (direction === "up" ? -1 : 1), direction)} />
                  <button type="button" data-action="remove" disabled={disabled} onClick={() => remove(index)} aria-label={`Remove ${itemName}`} title="Remove" className={cn(iconButtonClass, "hover:bg-destructive/10 hover:text-destructive")}>
                    <Icon name="x" className="size-4" />
                  </button>
                </div>
              ) : null}
              {hasEffort || reason ? (
                <div className="col-span-2 col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  {hasEffort ? (
                    <label className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Effort</span>
                      <select value={row.effort ?? ""} disabled={disabled || !canManage} onChange={(event) => setEffort(index, event.target.value)} aria-label={`Effort for ${itemName}`} className={cn(fieldCompactClass, "[@media(pointer:coarse)]:h-11")}>
                        <option value="">Not set</option>
                        {model?.efforts?.map((effort) => (
                          <option key={effort} value={effort}>
                            {effort}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {reason ? (
                    <p className="flex min-w-0 items-start gap-1.5 text-xs text-warning">
                      <Icon lucideIconName="MinusCircle" className="mt-px size-3.5 shrink-0" />
                      <span className="min-w-0">Skipped, {reason}</span>
                    </p>
                  ) : null}
                  {reason && onAllow
                    ? (fixesFor?.(row.provider, row.model) ?? [])
                        // One answer covers every model of a provider, so only its first row that needs it offers the button.
                        .filter((field) => !rows.slice(0, index).some((each) => each.provider === row.provider && fixesFor?.(each.provider, each.model).includes(field)))
                        .map((field) => (
                        <button
                          key={field}
                          type="button"
                          disabled={disabled}
                          aria-label={`${field === "paidUse" ? "Allow paid use" : "Allow prompt training"} for ${facts.providers.find((each) => each.id === row.provider)?.label ?? row.provider}`}
                          onClick={async (event) => {
                            // The button goes away once the entry runs, so focus moves to its row.
                            const item = event.currentTarget.closest("li");
                            if (await onAllow(row.provider, field)) item?.focus({ preventScroll: true });
                          }}
                          className={buttonVariants.small}
                        >
                          {field === "paidUse" ? "Allow paid use" : "Allow prompt training"}
                        </button>
                      ))
                    : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {canManage ? (
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-56 text-sm font-medium">
            Model to add to {name}
            <select value={adding} onChange={(event) => setAdding(event.target.value)} disabled={disabled} className={cn(fieldClass, "mt-1.5 font-normal")}>
              <option value="">Choose a model</option>
              {addable.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.text}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={add} disabled={disabled || !adding} aria-label={`Add model to ${name}`} className={cn(buttonVariants.small, "h-11")}>
            <Icon lucideIconName="Plus" className="size-4" />
            Add model
          </button>
        </div>
      ) : null}
    </div>
  );
}

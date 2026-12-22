"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { ChainFacts, ChainItem } from "@sahan-sac/ai-core/chain";
import type { Effort } from "@sahan-sac/ai-core/models";

import { Button } from "@/components/admin/ui/button";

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
  onChange: (items: ChainItem[]) => void;
}

function toItems(rows: Row[]): ChainItem[] {
  return rows.map((row) => (row.effort ? { provider: row.provider, model: row.model, effort: row.effort } : { provider: row.provider, model: row.model }));
}

export default function ChainEditor({ name, initial, facts, canManage, disabled, reasonFor, onChange }: ChainEditorProps) {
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
    <div className="space-y-4">
      <ol ref={list} aria-label={`Models in order: ${name}`} className="space-y-2">
        {rows.length === 0 ? <li className="text-sm text-muted-foreground">No models. Add one to save this chain.</li> : null}
        {rows.map((row, index) => {
          const itemName = labelOf(row.provider, row.model);
          const model = modelOf(row.provider, row.model);
          const reason = reasonFor(row.provider, row.model);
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
                <span className="text-sm font-medium">{itemName}</span>
                {canManage ? (
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" data-action="up" disabled={disabled || index === 0} onClick={() => move(index, index - 1, "up")} aria-label={`Move ${itemName} up`} className="min-h-6 min-w-6">
                      Up
                    </Button>
                    <Button type="button" variant="outline" size="sm" data-action="down" disabled={disabled || index === rows.length - 1} onClick={() => move(index, index + 1, "down")} aria-label={`Move ${itemName} down`} className="min-h-6 min-w-6">
                      Down
                    </Button>
                    <Button type="button" variant="ghost" size="sm" data-action="remove" disabled={disabled} onClick={() => remove(index)} aria-label={`Remove ${itemName}`} className="min-h-6 min-w-6">
                      Remove
                    </Button>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-9 text-sm">
                {model?.efforts && model.efforts.length > 0 ? (
                  <label className="flex items-center gap-2">
                    <span>Effort</span>
                    <select value={row.effort ?? ""} disabled={disabled || !canManage} onChange={(event) => setEffort(index, event.target.value)} aria-label={`Effort for ${itemName}`} className="min-h-6 rounded-md border border-input bg-background px-2">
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
            <span>Model to add to {name}</span>
            <select value={adding} onChange={(event) => setAdding(event.target.value)} disabled={disabled} className="min-h-6 max-w-full rounded-md border border-input bg-background px-2">
              <option value="">Choose a model</option>
              {addable.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.text}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" variant="outline" onClick={add} disabled={disabled || !adding} aria-label={`Add model to ${name}`}>
            Add model
          </Button>
        </div>
      ) : null}
    </div>
  );
}

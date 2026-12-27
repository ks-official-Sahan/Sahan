"use client";

import { useEffect, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import MoveButtons from "@/components/admin/ui/MoveButtons";
import { badgeSuccessClass, buttonVariants, fieldClass, iconButtonClass } from "@/components/admin/ui/styles";
import { explainChain, type ChainFacts, type SkipReason } from "@/lib/media/upload-chain";
import { cn } from "@/lib/utils";

// One Upload chain as an ordered list (#201). Rows move with the Up and Down
// buttons; each change is announced in one live region, and focus stays on the
// row that moved. The parent holds the ids and the save.

const REASON: Record<SkipReason, string> = {
  unknown: "this account no longer exists. Remove it",
  "read-only": "it is read-only",
  "not-tested": "it has not passed its connection test",
  unreadable: "its saved credentials cannot be opened",
  full: "it is marked full",
  "over-cap": "it is over its storage cap",
};

export default function UploadChainList({ name, ids, facts, disabled, onChange }: { name: string; ids: string[]; facts: ChainFacts; disabled: boolean; onChange: (ids: string[]) => void }) {
  const [adding, setAdding] = useState("");
  const [announce, setAnnounce] = useState("");
  const root = useRef<HTMLDivElement>(null);
  // The row and control that take focus once the new order is on screen; row null is the account picker.
  const focusAfter = useRef<{ id: string | null; action: string } | null>(null);

  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target.id === null) {
      root.current?.querySelector<HTMLElement>("select")?.focus();
      return;
    }
    const row = root.current?.querySelector(`[data-row="${CSS.escape(target.id)}"]`);
    const control = (action: string) => row?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    const used = control(target.action);
    // At the top or bottom the used button is disabled and cannot hold focus: use its opposite.
    (used?.disabled ? control(target.action === "up" ? "down" : "up") : used)?.focus();
  }, [ids]);

  const nameOf = (id: string) => facts.accounts.find((account) => account.id === id)?.name ?? id;
  const { next, skipped } = explainChain(ids, facts);
  const addable = facts.accounts.filter((account) => !ids.includes(account.id));

  function move(index: number, direction: "up" | "down") {
    const to = index + (direction === "up" ? -1 : 1);
    const moved = [...ids];
    const [id] = moved.splice(index, 1);
    moved.splice(to, 0, id!);
    focusAfter.current = { id: id!, action: direction };
    onChange(moved);
    setAnnounce(`${nameOf(id!)} moved to position ${to + 1} of ${ids.length}.`);
  }

  function remove(index: number) {
    const left = ids.filter((_, i) => i !== index);
    focusAfter.current = { id: left[Math.min(index, left.length - 1)] ?? null, action: "remove" };
    onChange(left);
    setAnnounce(`${nameOf(ids[index]!)} removed. ${left.length} left.`);
  }

  function add() {
    if (!adding) return;
    // The picker goes away with the last account to add: focus stays on the new row then.
    focusAfter.current = addable.length > 1 ? { id: null, action: "add" } : { id: adding, action: "remove" };
    onChange([...ids, adding]);
    setAnnounce(`${nameOf(adding)} added at position ${ids.length + 1} of ${ids.length + 1}.`);
    setAdding("");
  }

  return (
    <div ref={root} className="space-y-4">
      <ol aria-label={`Accounts in order: ${name}`} className="divide-y divide-border border-y border-border">
        {ids.length === 0 ? <li className="py-6 text-sm text-muted-foreground">No accounts yet. Add the one to try first.</li> : null}
        {ids.map((id, index) => (
          <li key={id} data-row={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
            <span aria-hidden="true" className={cn("grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums", skipped[id] ? "border-dashed border-input text-muted-foreground" : "border-border bg-muted")}>
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 basis-32 space-y-1">
              <p className="break-words text-sm font-semibold">{nameOf(id)}</p>
              {id === next ? <span className={badgeSuccessClass}>Takes the next file</span> : null}
              {skipped[id] ? (
                <p className="flex items-start gap-1.5 text-xs text-warning">
                  <Icon lucideIconName="MinusCircle" className="mt-px size-3.5 shrink-0" />
                  <span className="min-w-0">Skipped: {REASON[skipped[id]]}.</span>
                </p>
              ) : null}
            </div>
            <div className="ml-auto flex">
              <MoveButtons name={nameOf(id)} first={index === 0} last={index === ids.length - 1} disabled={disabled} onMove={(direction) => move(index, direction)} />
              <button type="button" data-action="remove" disabled={disabled} onClick={() => remove(index)} aria-label={`Remove ${nameOf(id)}`} title="Remove" className={cn(iconButtonClass, "hover:bg-destructive/10 hover:text-destructive")}>
                <Icon name="x" className="size-4" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
      {addable.length > 0 ? (
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-56 text-sm font-medium">
          Account to add to {name}
          <select value={adding} onChange={(event) => setAdding(event.target.value)} disabled={disabled} className={cn(fieldClass, "mt-1.5 font-normal")}>
            <option value="">Choose an account</option>
            {addable.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={add} disabled={disabled || !adding} aria-label={`Add account to ${name}`} className={cn(buttonVariants.small, "h-11")}>
          <Icon lucideIconName="Plus" className="size-4" />
          Add account
        </button>
      </div>
      ) : null}
    </div>
  );
}

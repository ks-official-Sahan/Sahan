"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { SubmitButton, useActionResult } from "@/components/admin/ui/ActionForm";
import type { ActionState } from "@/lib/actions/state";
import { cn } from "@/lib/utils";

/** One on/off choice: its words on the left, a native checkbox drawn as a switch on the right. The hint sits outside the label, so it is not read as part of the name. */
export function SwitchRow({ name, label, hint, on, disabled = false }: { name: string; label: ReactNode; hint?: ReactNode; on: boolean; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="min-w-0 space-y-1">
        <label htmlFor={id} className={cn("block text-sm font-semibold", !disabled && "cursor-pointer")}>
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="max-w-[60ch] text-xs text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
      <input id={id} type="checkbox" name={name} defaultChecked={on} disabled={disabled} aria-describedby={hint ? `${id}-hint` : undefined} className="admin-switch" />
    </div>
  );
}

/** A section's save button, with a note while its form holds changes that are not saved: the page has several forms, and each saves alone. */
export function SaveBar({ children }: { children: ReactNode }) {
  const result = useActionResult();
  const bar = useRef<HTMLDivElement>(null);
  // The result that was showing when the form was last edited. A newer, successful one means the edit is saved.
  const [editedAt, setEditedAt] = useState<ActionState | null>(null);

  useEffect(() => {
    const form = bar.current?.closest("form");
    if (!form) return;
    const edited = () => setEditedAt(result);
    form.addEventListener("input", edited);
    return () => form.removeEventListener("input", edited);
  }, [result]);

  const unsaved = editedAt !== null && (editedAt === result || !result.ok);
  return (
    <div ref={bar} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4">
      <SubmitButton variant="small" pendingLabel="Saving...">
        {children}
      </SubmitButton>
      {unsaved ? <p className="text-xs font-medium text-warning">Not saved yet</p> : null}
    </div>
  );
}

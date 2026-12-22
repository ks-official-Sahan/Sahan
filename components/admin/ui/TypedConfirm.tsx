"use client";

import { useId, useState } from "react";

import { buttonVariants, fieldClass } from "./styles";
import { typedConfirmMatches } from "./typed-confirm";

// A destructive action that needs the exact name typed first. Reusable: the caller
// says what the name is, what the button does, and what happens next. The server
// checks the same name again; this only keeps the button off until it matches.

export default function TypedConfirm({
  expected,
  fieldLabel,
  actionLabel,
  explanation,
  pending,
  pendingLabel = "Removing…",
  onConfirm,
}: {
  expected: string;
  fieldLabel: string;
  actionLabel: string;
  /** What takes over or stops once confirmed. */
  explanation: string;
  pending?: boolean;
  /** Shown on the button while pending. */
  pendingLabel?: string;
  onConfirm: (typed: string) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const ready = typedConfirmMatches(typed, expected) && !pending;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onConfirm(typed.trim());
      }}
    >
      <p className="text-sm text-muted-foreground" id={`${id}-explain`}>
        {explanation}
      </p>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-input`} className="text-sm font-medium">
          {fieldLabel}
        </label>
        <input
          id={`${id}-input`}
          className={fieldClass}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-explain ${id}-hint`}
          onChange={(event) => setTyped(event.target.value)}
        />
        <p className="text-xs text-muted-foreground" id={`${id}-hint`}>
          Type {expected} to confirm.
        </p>
      </div>
      <button type="submit" className={buttonVariants.smallDanger} disabled={!ready} aria-disabled={!ready}>
        {pending ? pendingLabel : actionLabel}
      </button>
    </form>
  );
}

"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * A 6 digit one-time code: six cells, one real input lying over them. One
 * input keeps what a code field needs for free (paste, the keyboard's code
 * suggestion, `autocomplete="one-time-code"`, a single label) and the cells
 * show how many digits are still missing. Anything that is not a digit is
 * dropped, so "123 456" pastes cleanly, and the sixth digit submits the form:
 * nobody has to find the button.
 */
export default function OtpField({
  id,
  label,
  autoFocus,
  busy,
  invalid = false,
  describedBy,
}: {
  id: string;
  label: string;
  autoFocus: boolean;
  busy: boolean;
  /** The last code was refused: the empty cells turn red until typing starts. */
  invalid?: boolean;
  describedBy?: string;
}) {
  const [value, setValue] = useState("");
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="relative mt-2">
        <input
          id={id}
          name="code"
          value={value}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          // Above 6 on purpose: a paste with spaces must arrive whole to be cleaned.
          maxLength={20}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
            // The DOM value is what the form submits; set it before submitting.
            event.target.value = digits;
            setValue(digits);
            if (digits.length === 6 && digits !== value && !busy) event.target.form?.requestSubmit();
          }}
          // The current cell shows the focus. Plain outline-none loses to the site-wide
          // :focus-visible outline, which drew a second ring around all six cells.
          className="peer absolute inset-0 z-10 size-full cursor-text rounded-xl bg-transparent text-transparent caret-transparent focus-visible:outline-none"
        />
        <div aria-hidden="true" className="grid grid-cols-6 gap-2 s480:gap-2.5">
          {Array.from({ length: 6 }, (_, index) => {
            const current = index === Math.min(value.length, 5);
            return (
              <span
                key={index}
                data-current={current || undefined}
                className={cn(
                  "grid h-14 place-items-center rounded-xl border bg-background text-xl font-semibold tabular-nums transition-[border-color,box-shadow,opacity] duration-150",
                  value[index] ? "border-foreground/50" : invalid && !value ? "border-destructive" : "border-input",
                  value.length === 6 && "border-primary",
                  busy && "opacity-60",
                  current && "otp-current"
                )}
              >
                {value[index] ?? ""}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

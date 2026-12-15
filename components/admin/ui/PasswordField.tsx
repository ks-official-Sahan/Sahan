"use client";

import { useEffect, useId, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import { copyText } from "@/lib/admin/copy-text";
import { generatePassword } from "@/lib/admin/generate-password";
import { PASSWORD_MIN_LENGTH, checkPassword } from "@/lib/auth/password-policy";
import { toast } from "@/lib/admin/toast";
import { cn } from "@/lib/utils";

import { useActionResult } from "./ActionForm";
import { fieldClass } from "./styles";

// One password input for every admin form: a show/hide toggle, and on fields
// that take a password someone else will use (a temporary password) a
// Generate button that fills a strong policy-passing value and a Copy button.
// The input carries data-secret, so ActionForm never restores it after a
// failed submit, even while it is shown as text.

const iconButton =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export interface PasswordInputProps {
  id?: string;
  name: string;
  autoComplete: "current-password" | "new-password";
  required?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Adds Generate and Copy buttons (temporary passwords set for someone else). */
  generate?: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export function PasswordInput({ id, name, generate = false, className, disabled, ...input }: PasswordInputProps) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const ref = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  // Hide the value again when the form is cleared after a successful action.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => {
      setVisible(false);
      setCopied(false);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  function fillGenerated() {
    const element = ref.current;
    if (!element) return;
    element.value = generatePassword();
    // Let React-free listeners (and validation styles) see the new value.
    element.dispatchEvent(new Event("input", { bubbles: true }));
    setVisible(true);
    setCopied(false);
    element.focus();
    element.select();
  }

  async function copy() {
    const value = ref.current?.value;
    if (!value) return;
    if (await copyText(value)) {
      setCopied(true);
      toast.success("Password copied.");
      return;
    }
    ref.current?.select();
    toast.error("Could not copy. Select the password and copy it yourself.");
  }

  const trailing = generate ? 3 : 1;
  return (
    <div className={cn("relative", className)}>
      <input
        ref={ref}
        id={inputId}
        name={name}
        type={visible ? "text" : "password"}
        data-secret=""
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        disabled={disabled}
        className={cn(fieldClass, visible && "font-mono", trailing === 3 ? "pr-28" : "pr-11")}
        {...input}
      />
      <div className="absolute inset-y-0 right-1 z-10 flex items-center gap-0.5">
        {generate ? (
          <>
            <button type="button" className={iconButton} onMouseDown={(event) => event.preventDefault()} onClick={fillGenerated} disabled={disabled} aria-label="Generate a strong password" title="Generate">
              <Icon name="sparkles" className="pointer-events-none size-[15px]" />
            </button>
            <button type="button" className={iconButton} onMouseDown={(event) => event.preventDefault()} onClick={copy} disabled={disabled} aria-label="Copy password" title="Copy">
              {copied ? <Icon name="checked" className="pointer-events-none size-[15px] text-emerald-600 dark:text-emerald-400" /> : <Icon name="copy" className="pointer-events-none size-[15px]" />}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className={iconButton}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible((shown) => !shown)}
          disabled={disabled}
          // Fixed name + aria-pressed: a toggle button must not also flip its label.
          aria-label="Show password"
          aria-pressed={visible}
          aria-controls={inputId}
          title={visible ? "Hide" : "Show"}
        >
          {visible ? <Icon name="eye-off" className="pointer-events-none size-[15px]" /> : <Icon name="eye" className="pointer-events-none size-[15px]" />}
        </button>
      </div>
    </div>
  );
}

/**
 * Live feedback for a new password, from the same checkPassword the server
 * runs (so it can never promise more than the action accepts): a bar that
 * fills to the minimum length, and the first rule still unmet. The server
 * also checks the email, which this field does not know.
 */
function PolicyMeter({ id, value, hint }: { id: string; value: string; hint?: string }) {
  const check = value ? checkPassword(value) : null;
  const ok = check?.ok ?? false;
  return (
    <div className="mt-1.5">
      <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          data-testid="password-meter"
          className={cn(
            "h-full origin-left rounded-full transition-[transform,background-color] duration-200 ease-out motion-reduce:transition-colors",
            ok ? "bg-emerald-500" : "bg-amber-500"
          )}
          style={{ transform: `scaleX(${Math.min(1, value.length / PASSWORD_MIN_LENGTH)})` }}
        />
      </div>
      {/* Polite: it only changes when a rule flips, not on every keystroke. */}
      <p id={id} aria-live="polite" className={cn("mt-1 text-xs", ok ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
        {!check ? hint : ok ? "Meets the password policy." : check.problems[0]}
      </p>
    </div>
  );
}

/** Label, password input and the field message from the surrounding ActionForm (same layout as Field). */
export function PasswordField({
  label,
  name,
  hint,
  className,
  policy = false,
  ...input
}: Omit<PasswordInputProps, "id" | "aria-invalid" | "aria-describedby"> & {
  label: string;
  hint?: string;
  /** Shows the live password-policy meter (fields that set a new password). */
  policy?: boolean;
}) {
  const state = useActionResult();
  const message = state.fieldErrors?.[name];
  // Unique per instance: the account page has several forms with a "password" field,
  // and a shared id points every label at the first one.
  const id = `f-${name}-${useId()}`;
  const wrapper = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");

  // The form clears itself after a successful action; clear the meter with it.
  useEffect(() => {
    if (!policy) return;
    const form = wrapper.current?.querySelector("input")?.form;
    if (!form) return;
    const onReset = () => setValue("");
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [policy]);

  const describedBy = [hint || policy ? `${id}-hint` : null, message ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div
      ref={wrapper}
      className={className}
      // Typing and the Generate button both fire input events that bubble here.
      onInput={policy ? (event) => setValue((event.target as HTMLInputElement).value) : undefined}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <PasswordInput id={id} name={name} className="mt-1.5" aria-invalid={message ? true : undefined} aria-describedby={describedBy} {...input} />
      {policy ? (
        <PolicyMeter id={`${id}-hint`} value={value} hint={hint} />
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {message ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

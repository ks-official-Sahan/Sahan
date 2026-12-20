"use client";

import Icon from "@/components/icons/Icon";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import { PRIVACY_REQUEST_KINDS, type PrivacyRequestKind } from "@/lib/privacy/schema";
import { TURNSTILE_PRIVACY_ACTION } from "@/lib/security/turnstile";
import { cn } from "@/lib/utils";
import React, { useEffect, useId, useRef, useState } from "react";

type Field = "name" | "email" | "kind" | "details";
type Errors = Partial<Record<Field, string>>;

const fieldClass = "min-h-12 w-full rounded-[12px] border border-bBORDERFADE bg-bFCARD px-4 text-[15px] placeholder:opacity-50 aria-[invalid=true]:border-red-600";
const labelClass = "mb-2 block text-sm font-semibold";
const hintClass = "font-normal opacity-60";
const DETAILS_MAX = 2000;
const ORDER: Field[] = ["name", "email", "kind", "details"];
const KINDS = Object.entries(PRIVACY_REQUEST_KINDS) as Array<[PrivacyRequestKind, string]>;

/** Client-side checks mirror lib/privacy/schema.ts; the server is the authority. */
function validate(form: FormData): Errors {
  const errors: Errors = {};
  const text = (key: string) => String(form.get(key) ?? "").trim();
  if (!text("name")) errors.name = "Your name is required.";
  if (!/^\S+@\S+\.\S+$/.test(text("email"))) errors.email = "Enter a valid email.";
  if (!text("kind")) errors.kind = "Choose what you need.";
  if (text("details").length > DETAILS_MAX) errors.details = `Keep it under ${DETAILS_MAX} characters.`;
  return errors;
}

const PrivacyRequestForm = () => {
  const id = useId();
  const successRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "submitting" | "success">("idle");
  const [formError, setFormError] = useState("");
  const [token, setToken] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [kind, setKind] = useState<PrivacyRequestKind | "">("");

  useEffect(() => {
    let live = true;
    fetch("/api/contact/token")
      .then(async (res) => {
        const data = res.ok ? ((await res.json()) as { token?: unknown }) : null;
        if (typeof data?.token !== "string" || !data.token) throw new Error(`token fetch failed: ${res.status}`);
        if (live) setToken(data.token);
      })
      .catch(() => live && setFormError("Could not prepare the form. Reload the page and try again."));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (status === "success") successRef.current?.focus();
  }, [status]);

  const fieldId = (field: Field) => `${id}-${field}`;
  const errorId = (field: Field) => `${id}-${field}-error`;
  const aria = (field: Field) => ({
    id: fieldId(field),
    "aria-invalid": Boolean(errors[field]),
    "aria-describedby": errors[field] ? errorId(field) : undefined,
  });
  const clear = (field: Field) => errors[field] && setErrors((current) => ({ ...current, [field]: undefined }));
  const error = (field: Field) =>
    errors[field] ? (
      <p id={errorId(field)} className="mt-2 text-sm text-red-700 dark:text-red-400">
        {errors[field]}
      </p>
    ) : null;
  const focusFirst = (found: Errors) => {
    const first = ORDER.find((field) => found[field]);
    if (first) document.getElementById(first === "kind" ? `${fieldId("kind")}-${KINDS[0][0]}` : fieldId(first))?.focus();
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === "submitting") return;
    const form = new FormData(event.currentTarget);
    const found = validate(form);
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) return focusFirst(found);
    if (!token) return setFormError("The form is still loading. Try again in a moment.");
    setStatus("submitting");
    try {
      const res = await fetch("/api/privacy-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          kind: form.get("kind"),
          details: form.get("details"),
          website: form.get("website"),
          token,
          turnstileToken,
        }),
      });
      if (res.ok) {
        setStatus("success");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: Errors };
      setStatus("idle");
      setFormError(data.error ?? "Something went wrong. Try again in a moment.");
      if (data.fields) {
        setErrors(data.fields);
        focusFirst(data.fields);
      }
    } catch {
      setStatus("idle");
      setFormError("Could not reach the server. Check your connection and try again.");
    } finally {
      // A Turnstile token is single-use.
      setTurnstileKey((key) => key + 1);
    }
  };

  if (status === "success") {
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        className="feedback-success flex flex-col items-start gap-4 rounded-[20px] border border-bBORDERFADE bg-bCARD p-6 outline-none s640:p-8"
      >
        <span className="grid size-12 place-items-center rounded-full bg-bICON_FADE text-bICON">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path className="feedback-check" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h2 className="text-xl font-semibold">Request received</h2>
        <p className="max-w-[52ch] leading-relaxed opacity-80">
          You&apos;ll get a written reply by email within one month, free of charge. If I need to confirm it&apos;s you, I&apos;ll ask by replying to the same address.
        </p>
      </div>
    );
  }

  const submitting = status === "submitting";
  return (
    <form noValidate onSubmit={submit} aria-busy={submitting} className="flex flex-col gap-6 rounded-[20px] border border-bBORDERFADE bg-bCARD p-6 s640:p-8">
      <div className="grid grid-cols-1 gap-6 s640:grid-cols-2">
        <div>
          <label htmlFor={fieldId("name")} className={labelClass}>Name</label>
          <input {...aria("name")} name="name" autoComplete="name" required maxLength={120} onChange={() => clear("name")} className={fieldClass} />
          {error("name")}
        </div>
        <div>
          <label htmlFor={fieldId("email")} className={labelClass}>
            Email <span className={hintClass}>(the one you used here)</span>
          </label>
          <input {...aria("email")} name="email" type="email" inputMode="email" autoComplete="email" required maxLength={254} onChange={() => clear("email")} placeholder="you@example.com" className={fieldClass} />
          {error("email")}
        </div>
      </div>
      <fieldset aria-describedby={errors.kind ? errorId("kind") : undefined}>
        <legend className={labelClass}>What do you need?</legend>
        <div className="grid grid-cols-1 gap-2 s640:grid-cols-2">
          {KINDS.map(([value, label]) => (
            <label
              key={value}
              className={cn(
                "press flex min-h-12 cursor-pointer items-center gap-3 rounded-[12px] border px-4 text-[15px] transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2",
                kind === value ? "border-bICON bg-bICON_FADE" : "border-bBORDERFADE bg-bFCARD hover:border-bICON",
              )}
            >
              <input
                id={`${fieldId("kind")}-${value}`}
                type="radio"
                name="kind"
                value={value}
                checked={kind === value}
                onChange={() => {
                  setKind(value);
                  clear("kind");
                }}
                className="size-5 shrink-0 accent-bICON"
              />
              {label}
            </label>
          ))}
        </div>
        {error("kind")}
      </fieldset>
      <div>
        <label htmlFor={fieldId("details")} className={labelClass}>
          Details <span className={hintClass}>(optional)</span>
        </label>
        <textarea
          {...aria("details")}
          name="details"
          rows={4}
          maxLength={DETAILS_MAX}
          onChange={() => clear("details")}
          placeholder="Which data, what should change, or anything that helps me find it."
          className={cn(fieldClass, "min-h-32 py-3 leading-relaxed")}
        />
        {error("details")}
      </div>
      {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <TurnstileWidget key={turnstileKey} action={TURNSTILE_PRIVACY_ACTION} onToken={setTurnstileToken} />
      {formError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {formError}
        </p>
      )}
      <div className="flex flex-col gap-3 s640:flex-row s640:items-center s640:justify-between">
        <p className="max-w-[44ch] text-sm leading-relaxed opacity-70">
          Used only to answer this request. Requests under 16 should come from a parent or guardian.
        </p>
        <button type="submit" disabled={submitting} className="btn btn-primary shrink-0">
          {submitting ? <Icon name="refresh" className="size-[18px] animate-spin" /> : <Icon name="send" className="size-[18px]" />}
          {submitting ? "Sending…" : "Send request"}
        </button>
      </div>
    </form>
  );
};

export default PrivacyRequestForm;

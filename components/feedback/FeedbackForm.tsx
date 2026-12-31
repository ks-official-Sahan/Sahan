"use client";

import Link from "next/link";
import Icon from "@/components/icons/Icon";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import type { PageContent } from "@/lib/cms/registry";
import { FEEDBACK_MESSAGE_MAX, FEEDBACK_MESSAGE_MIN } from "@/lib/feedback/limits";
import { TURNSTILE_FEEDBACK_ACTION } from "@/lib/security/turnstile";
import { cn } from "@/lib/utils";
import React, { useEffect, useId, useRef, useState } from "react";

type Field = "name" | "email" | "roleLine" | "message" | "rating" | "serviceGroupId" | "consent" | "avatar";
type Errors = Partial<Record<Field, string>>;

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX = 2 * 1024 * 1024;

const fieldClass = "min-h-12 w-full rounded-[12px] border border-bBORDERFADE bg-bFCARD px-4 text-[15px] placeholder:opacity-50 aria-[invalid=true]:border-red-600";
const labelClass = "mb-2 block text-sm font-semibold";
const hintClass = "font-normal opacity-60";

interface FeedbackFormProps {
  content: PageContent<"feedback">["form"];
  services: Array<{ id: string; name: string }>;
  /** The Feedback invite it is opened from: its token goes with the post, the rest prefills the form. */
  invite?: { token: string; name: string; email: string | null; serviceGroupId: string | null };
}

/** Client-side checks mirror lib/feedback/schema.ts; the server is the authority. */
function validate(form: FormData): Errors {
  const errors: Errors = {};
  const text = (key: string) => String(form.get(key) ?? "").trim();
  if (!text("name")) errors.name = "Your name is required.";
  if (!/^\S+@\S+\.\S+$/.test(text("email"))) errors.email = "Enter a valid email.";
  const message = text("message");
  if (message.length < FEEDBACK_MESSAGE_MIN) errors.message = `Write at least ${FEEDBACK_MESSAGE_MIN} characters.`;
  else if (message.length > FEEDBACK_MESSAGE_MAX) errors.message = `Keep it under ${FEEDBACK_MESSAGE_MAX} characters.`;
  if (!form.get("consent")) errors.consent = "Please agree so it can be shown on the site.";
  return errors;
}

const ORDER: Field[] = ["name", "email", "roleLine", "serviceGroupId", "rating", "message", "avatar", "consent"];

const FeedbackForm = ({ content, services, invite }: FeedbackFormProps) => {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "submitting" | "success">("idle");
  const [formError, setFormError] = useState("");
  const [token, setToken] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [length, setLength] = useState(0);
  const [rating, setRating] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/contact/token")
      .then((res) => res.json())
      .then((data: { token?: string }) => live && data.token && setToken(data.token))
      .catch(() => live && setFormError("Could not prepare the form. Reload the page and try again."));
    return () => {
      live = false;
    };
  }, []);

  // Object URLs hold the file in memory until revoked.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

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
    if (first) document.getElementById(first === "rating" ? `${fieldId("rating")}-1` : fieldId(first))?.focus();
  };

  const pickAvatar = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    clear("avatar");
    if (!file) return setPreview(null);
    if (!AVATAR_TYPES.includes(file.type) || file.size > AVATAR_MAX) {
      event.target.value = "";
      setPreview(null);
      setErrors((current) => ({ ...current, avatar: "Use a JPEG, PNG or WebP photo up to 2 MB." }));
      return;
    }
    setPreview(URL.createObjectURL(file));
  };

  const removeAvatar = () => {
    if (fileRef.current) fileRef.current.value = "";
    setPreview(null);
    fileRef.current?.focus();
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

    form.set("token", token);
    form.set("turnstileToken", turnstileToken);
    if (invite) form.set("invite", invite.token);
    const file = form.get("avatar");
    if (file instanceof File && file.size === 0) form.delete("avatar");

    setStatus("submitting");
    try {
      const res = await fetch("/api/feedback", { method: "POST", body: form });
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
        <h2 className="text-xl font-semibold">{content.successTitle}</h2>
        <p className="max-w-[52ch] leading-relaxed opacity-80">
          {content.successText}
        </p>
      </div>
    );
  }

  const submitting = status === "submitting";

  return (
    <form ref={formRef} noValidate onSubmit={submit} aria-busy={submitting} className="flex flex-col gap-5 rounded-[20px] border border-bBORDERFADE bg-bCARD p-6 s640:p-8">
      <div>
        <h2 className="text-xl font-semibold">{content.title}</h2>
        <p className="mt-2 text-sm leading-relaxed opacity-70">{content.intro}</p>
      </div>

      <div className="grid grid-cols-1 gap-5 s640:grid-cols-2">
        <div>
          <label htmlFor={fieldId("name")} className={labelClass}>Name</label>
          <input {...aria("name")} name="name" defaultValue={invite?.name} autoComplete="name" required maxLength={120} onChange={() => clear("name")} className={fieldClass} />
          {error("name")}
        </div>
        <div>
          <label htmlFor={fieldId("email")} className={labelClass}>
            Email <span className={hintClass}>(never shown)</span>
          </label>
          <input {...aria("email")} name="email" defaultValue={invite?.email ?? undefined} type="email" inputMode="email" autoComplete="email" required maxLength={254} onChange={() => clear("email")} placeholder="you@example.com" className={fieldClass} />
          {error("email")}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 s640:grid-cols-2">
        <div>
          <label htmlFor={fieldId("roleLine")} className={labelClass}>
            Role and company <span className={hintClass}>(optional)</span>
          </label>
          <input {...aria("roleLine")} name="roleLine" autoComplete="organization-title" maxLength={160} onChange={() => clear("roleLine")} placeholder="Founder, Acme" className={fieldClass} />
          {error("roleLine")}
        </div>
        {services.length > 0 && (
          <div>
            <label htmlFor={fieldId("serviceGroupId")} className={labelClass}>
              Service <span className={hintClass}>(optional)</span>
            </label>
            <select {...aria("serviceGroupId")} name="serviceGroupId" defaultValue={invite?.serviceGroupId ?? ""} className={cn(fieldClass, "appearance-none")}>
              <option value="">Choose a service</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>{service.name}</option>
              ))}
            </select>
            {error("serviceGroupId")}
          </div>
        )}
      </div>

      <fieldset aria-describedby={errors.rating ? errorId("rating") : undefined}>
        <legend className={labelClass}>
          Rating <span className={hintClass}>(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {["1", "2", "3", "4", "5"].map((value) => (
            <label
              key={value}
              className={cn(
                "press flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full border px-3 text-sm font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2",
                rating && Number(value) <= Number(rating) ? "border-transparent bg-bICON_FADE text-bICON" : "border-bBORDERFADE bg-bFCARD opacity-80 hover:opacity-100",
              )}
            >
              <input id={`${fieldId("rating")}-${value}`} type="radio" name="rating" value={value} checked={rating === value} onChange={() => setRating(value)} className="sr-only" />
              {value}
              <span aria-hidden="true">★</span>
              <span className="sr-only">{value === "1" ? "star" : "stars"}</span>
            </label>
          ))}
          {rating && (
            <button type="button" onClick={() => setRating("")} className="btn btn-quiet btn-sm">Clear</button>
          )}
        </div>
        {error("rating")}
      </fieldset>

      <div>
        <label htmlFor={fieldId("message")} className={labelClass}>Your feedback</label>
        <textarea
          {...aria("message")}
          aria-describedby={[errors.message ? errorId("message") : null, `${id}-count`].filter(Boolean).join(" ")}
          name="message"
          rows={6}
          required
          maxLength={FEEDBACK_MESSAGE_MAX}
          onChange={(event) => {
            setLength(event.target.value.trim().length);
            clear("message");
          }}
          placeholder="What was it like to work together? What changed for you?"
          className={cn(fieldClass, "min-h-[160px] resize-y py-3")}
        />
        <p id={`${id}-count`} className="mt-2 text-right text-xs tabular-nums opacity-60">
          {length < FEEDBACK_MESSAGE_MIN ? `${FEEDBACK_MESSAGE_MIN - length} more ${FEEDBACK_MESSAGE_MIN - length === 1 ? "character" : "characters"} needed` : `${length} / ${FEEDBACK_MESSAGE_MAX}`}
        </p>
        {error("message")}
      </div>

      <div>
        <span className={labelClass} id={`${id}-avatar-label`}>
          Photo <span className={hintClass}>(optional, shown next to your name)</span>
        </span>
        <div className="flex items-center gap-4">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- in-memory preview of a file not uploaded yet
            <img src={preview} alt="Your photo preview" width={56} height={56} className="size-14 rounded-full object-cover" />
          ) : (
            <span aria-hidden="true" className="grid size-14 place-items-center rounded-full border border-dashed border-bBORDERFADE opacity-60">
              <Icon name="user" className="size-5" />
            </span>
          )}
          <div className="flex flex-wrap gap-2">
            <label htmlFor={fieldId("avatar")} className="btn btn-quiet btn-sm cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
              <Icon name="upload" className="size-4" />
              {preview ? "Change photo" : "Add photo"}
              <input ref={fileRef} {...aria("avatar")} aria-labelledby={`${id}-avatar-label`} name="avatar" type="file" accept={AVATAR_TYPES.join(",")} onChange={pickAvatar} className="sr-only" />
            </label>
            {preview && (
              <button type="button" onClick={removeAvatar} className="btn btn-quiet btn-sm">
                <Icon name="x" className="size-4" />
                Remove
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-xs opacity-60">JPEG, PNG or WebP, up to 2 MB. Cropped to a square.</p>
        {error("avatar")}
      </div>

      {/* Honeypot: hidden from people and assistive tech. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div>
        <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
          <input {...aria("consent")} name="consent" type="checkbox" onChange={() => clear("consent")} className="mt-0.5 size-5 shrink-0 accent-bICON" />
          <span>I agree that my name, photo, role and feedback can be shown on this site. I can ask for it to be removed at any time. I am 16 or older and have read the{" "}
            <Link href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">privacy policy</Link>.</span>
        </label>
        {error("consent")}
      </div>

      <TurnstileWidget key={turnstileKey} action={TURNSTILE_FEEDBACK_ACTION} onToken={setTurnstileToken} />

      <button type="submit" disabled={submitting} className="btn btn-primary">
        {submitting ? <Icon name="refresh" className="size-[18px] animate-spin" /> : <Icon name="send" className="size-[18px]" />}
        {submitting ? "Sending…" : content.submitLabel}
      </button>

      <p role="alert" className="text-sm leading-relaxed text-red-700 empty:hidden dark:text-red-400">{formError}</p>
    </form>
  );
};

export default FeedbackForm;

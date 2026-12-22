"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import TurnstileWidget from "@/components/security/TurnstileWidget";
import { Site } from "@/config/site";
import { TURNSTILE_CONTACT_ACTION } from "@/lib/security/turnstile";

type Field = "name" | "email" | "message";

const FIELDS: Field[] = ["name", "email", "message"];
// 16px text: iOS zooms the page when a smaller field takes focus.
const fieldClass = "min-h-10 w-full rounded-[12px] border border-bBORDERFADE bg-bFCARD px-3 py-2 text-base aria-[invalid=true]:border-red-600";
const labelClass = "mb-1 block text-xs font-semibold";
const quietButton = "press min-h-8 rounded-full px-3 text-xs font-semibold underline underline-offset-4";

export interface ChatContactFormProps {
  /** Shown above the fields, e.g. why the assistant cannot answer now. */
  intro?: string;
  /** Puts the cursor in the first field. Only when the visitor opened the form themselves. */
  autoFocus?: boolean;
  /** Shows a close button. Leave it out where the form is the only thing to show. */
  onClose?: () => void;
}

/**
 * The short contact form inside the chat. It needs no AI, no conversation and no
 * AI reply: it posts to /api/chat/contact, which links the lead to the visitor's
 * conversation when there is one. Nothing typed here goes to /api/chat.
 */
export default function ChatContactForm({ intro = "Send Sahan a message and he will reply by email.", autoFocus = false, onClose }: ChatContactFormProps) {
  const id = useId();
  const [values, setValues] = useState<Record<Field, string>>({ name: "", email: "", message: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "limited" | "failed">("idle");
  const [token, setToken] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  // Bumped after a failed try: the timing token may be too old and a Turnstile token works once.
  const [attempt, setAttempt] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const sentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/contact/token")
      .then((response) => response.json())
      .then((data: { token?: string }) => {
        if (!cancelled && data.token) setToken(data.token);
      })
      // Without a token, sending shows the email address instead.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (autoFocus) nameRef.current?.focus();
  }, [autoFocus]);

  // The focused button is gone once the form is replaced by the thank-you line.
  useEffect(() => {
    if (status === "sent") sentRef.current?.focus();
  }, [status]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (status === "sending") return;

    const found: Partial<Record<Field, string>> = {};
    if (!values.name.trim()) found.name = "Enter your name.";
    if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) found.email = "Enter a valid email address.";
    if (values.message.trim().length < 10) found.message = "Write at least 10 characters.";
    setErrors(found);
    const firstInvalid = FIELDS.find((field) => found[field]);
    if (firstInvalid) {
      document.getElementById(`${id}-${firstInvalid}`)?.focus();
      return;
    }

    setStatus("sending");
    try {
      const response = await fetch("/api/chat/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // website is the honeypot, always empty from this form.
        body: JSON.stringify({ ...values, website: "", token, turnstileToken }),
      });
      if (response.ok) {
        setStatus("sent");
        return;
      }
      setStatus(response.status === 429 ? "limited" : "failed");
    } catch {
      setStatus("failed");
    }
    setAttempt((count) => count + 1);
  };

  if (status === "sent") {
    return (
      <div className="rounded-[16px] border border-bBORDERFADE p-3 text-sm">
        <p ref={sentRef} tabIndex={-1} className="outline-none">
          Thanks! Your message was sent. Sahan will reply to {values.email.trim()}.
        </p>
        {onClose ? (
          <button type="button" onClick={onClose} className={`${quietButton} mt-2 -ml-3`}>
            Back to the chat
          </button>
        ) : null}
      </div>
    );
  }

  const field = (name: Field) => ({
    id: `${id}-${name}`,
    name,
    required: true,
    value: values[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValues((current) => ({ ...current, [name]: event.target.value }));
      if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
    },
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
    className: fieldClass,
  });
  const error = (name: Field) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form noValidate onSubmit={submit} aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-[16px] border border-bBORDERFADE p-3">
      <div>
        <h3 id={`${id}-title`} className="text-sm font-semibold">Contact Sahan</h3>
        <p className="mt-1 text-xs leading-relaxed text-secondaryT">{intro}</p>
      </div>
      <div>
        <label htmlFor={`${id}-name`} className={labelClass}>Your name</label>
        <input {...field("name")} ref={nameRef} autoComplete="name" maxLength={200} />
        {error("name")}
      </div>
      <div>
        <label htmlFor={`${id}-email`} className={labelClass}>Your email</label>
        <input {...field("email")} type="email" inputMode="email" autoComplete="email" maxLength={254} />
        {error("email")}
      </div>
      <div>
        <label htmlFor={`${id}-message`} className={labelClass}>Your message</label>
        <textarea {...field("message")} rows={3} maxLength={5000} />
        {error("message")}
      </div>

      <TurnstileWidget key={attempt} action={TURNSTILE_CONTACT_ACTION} onToken={setTurnstileToken} />

      <p className="text-xs leading-relaxed text-secondaryT">
        This form goes to Sahan, not to the AI. You must be 16 or older. See the{" "}
        <Link href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">privacy policy</Link>.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {/* aria-disabled, not disabled: a disabled button drops keyboard focus. */}
        <button type="submit" aria-disabled={status === "sending"} className="press min-h-9 rounded-full bg-bICON px-4 text-sm font-semibold text-white aria-disabled:opacity-50 dark:text-black">
          Send to Sahan
        </button>
        {onClose ? (
          <button type="button" onClick={onClose} className={quietButton}>
            Not now
          </button>
        ) : null}
      </div>
      <p role="status" className="text-xs leading-relaxed">
        {status === "sending" ? "Sending..." : null}
        {status === "limited" ? "Too many messages were sent. Please wait a few minutes and try again." : null}
        {status === "failed" ? (
          <>
            Your message could not be sent. Try again, or email{" "}
            <a href={`mailto:${Site.email}`} className="underline underline-offset-4">{Site.email}</a>.
          </>
        ) : null}
      </p>
    </form>
  );
}

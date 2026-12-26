"use client";

import { useEffect, useRef, useState, type FormEvent, type HTMLInputTypeAttribute } from "react";

import Notice from "@/components/admin/ui/Notice";
import { buttonVariants, cardClass, fieldClass, fieldPairClass } from "@/components/admin/ui/styles";
import { createMediaAccountAction, setMediaAccountLimitsAction, testMediaAccountAction, updateMediaAccountAction } from "@/lib/actions/media-accounts";
import type { ConnectionResult } from "@/lib/media/accounts/connection-test";
import type { AccountView } from "@/lib/media/accounts/core";
import { cn } from "@/lib/utils";

import { fieldsOf, gigabytes, idFrom, readCap, SERVICES, serviceOf, stepText, type ServiceId } from "./account-copy";
import type { Act } from "./MediaAccounts";

// Adds or edits one Media account (#200). A save stores the account and then
// tests it, so after a failed test the same form goes on as an edit. What is
// typed here stays in this component's state and in the request that saves it.

function Field({ name, label, value, onChange, error, hint, type = "text", optional = false, disabled = false, placeholder }: { name: string; label: string; value: string; onChange: (value: string) => void; error?: string; hint?: string; type?: HTMLInputTypeAttribute; optional?: boolean; disabled?: boolean; placeholder?: string }) {
  const id = `account-field-${name}`;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional ? " (optional)" : ""}
      </label>
      <input
        id={id}
        className={fieldClass}
        type={type}
        inputMode={name === "storageCapBytes" || name === "creditCap" ? "decimal" : undefined}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** What the server gives a new account by itself: R2 starts at its free 10 GB. */
const startCap = (service: ServiceId) => (service === "r2" ? "10" : "");

export interface AccountFormProps {
  /** The account to edit; null adds one. */
  account: AccountView | null;
  canReveal: boolean;
  /** Without the encryption key only the caps can be saved. */
  keyMissing: boolean;
  siteOrigin: string;
  busy: boolean;
  act: Act;
  say: (text: string) => void;
  /** Closes the form. `id`: the account it leaves behind, if any. */
  onClose: (id: string | null, text?: string) => void;
}

export default function AccountForm({ account, canReveal, keyMissing, siteOrigin, busy, act, say, onClose }: AccountFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [service, setService] = useState<ServiceId>(account ? serviceOf(account.provider, account.settings) : "cloudinary");
  const [name, setName] = useState(account?.name ?? "");
  const [typedId, setTypedId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({ ...account?.settings });
  const [savedCaps, setSavedCaps] = useState({ storage: gigabytes(account?.storageCapBytes ?? null), credits: account?.creditCap?.toString() ?? "" });
  const [caps, setCaps] = useState(savedCaps);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Set once the account exists: from then on a save changes it.
  const [saved, setSaved] = useState<string | null>(account?.id ?? null);
  const [failed, setFailed] = useState<Extract<ConnectionResult, { passed: false }> | null>(null);

  // A refused save puts the cursor in the first field it is about.
  useEffect(() => {
    if (Object.keys(errors).length > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  const fields = fieldsOf(service);
  const isCloudinary = service === "cloudinary";
  const id = saved ?? typedId ?? idFrom(name);
  const valuesOf = (secret: boolean) => Object.fromEntries(fields.filter((field) => field.secret === secret && values[field.name]?.trim()).map((field) => [field.name, values[field.name].trim()]));
  const settings = valuesOf(false);
  const secrets = valuesOf(true);
  const before = account?.settings ?? {};
  // An account added in this form is always sent again: its values may already differ from the stored ones.
  const connects = !account || Object.keys(secrets).length > 0 || [...Object.keys(settings), ...Object.keys(before)].some((key) => (settings[key] ?? "") !== (before[key] ?? ""));

  function finish(test: ConnectionResult | null) {
    if (test && !test.passed) {
      setFailed(test);
      return say(`Saved, but the connection test failed: ${stepText(test.step)}.`);
    }
    onClose(id, test ? "Saved. The connection test passed." : "Saved, but the connection test did not finish. Test the account again.");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const storageCapBytes = readCap(caps.storage, "GB");
    const creditCap = isCloudinary ? readCap(caps.credits, "credits") : null;
    const wrong: Record<string, string> = {
      ...(service === "other" && !settings.endpoint ? { endpoint: "This is required." } : {}),
      ...(storageCapBytes === undefined ? { storageCapBytes: "This must be a number of gigabytes above 0, or blank." } : {}),
      ...(creditCap === undefined ? { creditCap: "This must be a number of credits above 0, or blank." } : {}),
    };
    setErrors(wrong);
    setFailed(null);
    if (Object.keys(wrong).length > 0) return say("Not saved. Check the marked fields.");

    let test: ConnectionResult | null = null;
    if (connects || name.trim() !== account?.name) {
      const result = await act("form", () => (saved ? updateMediaAccountAction({ id, name, settings, secrets }) : createMediaAccountAction({ id, name, provider: SERVICES[service].provider, settings, secrets })));
      if (!("ok" in result)) return setErrors(result.fields ?? {});
      setSaved(id);
      test = result.test;
    }
    if (caps.storage !== savedCaps.storage || caps.credits !== savedCaps.credits) {
      const result = await act("form", () => setMediaAccountLimitsAction({ id, storageCapBytes, ...(isCloudinary ? { creditCap } : {}) }));
      if (!("ok" in result)) return setErrors(result.fields ?? {});
      setSavedCaps(caps);
    }
    if (connects) finish(test);
    else onClose(id, "Saved.");
  }

  async function testAgain() {
    const result = await act("form", () => testMediaAccountAction({ id }));
    if ("ok" in result) finish(result.test);
  }

  const set = (field: string) => (value: string) => setValues((current) => ({ ...current, [field]: value }));
  const waiting = busy ? "opacity-60" : "";

  return (
    <form ref={form} onSubmit={(event) => void submit(event)} noValidate aria-labelledby="account-form" className={cn(cardClass, "space-y-6 p-4 s640:p-6")}>
      <h2 id="account-form" tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none [overflow-wrap:anywhere]">
        {account ? `Edit ${account.name}` : "Add an account"}
      </h2>

      <fieldset disabled={keyMissing} className="min-w-0 space-y-4">
        <legend className="sr-only">Connection</legend>
        {account ? null : (
          <div className="space-y-1.5">
            <label htmlFor="account-field-service" className="text-sm font-medium">
              Service
            </label>
            <select
              id="account-field-service"
              className={fieldClass}
              value={service}
              disabled={saved !== null}
              onChange={(event) => {
                const next = event.target.value as ServiceId;
                setService(next);
                setErrors({});
                setSavedCaps({ storage: startCap(next), credits: "" });
                setCaps({ storage: startCap(next), credits: "" });
              }}
            >
              {Object.entries(SERVICES).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className={fieldPairClass}>
          <Field name="name" label="Name" value={name} onChange={setName} error={errors.name} />
          <Field name="id" label="Id" value={id} onChange={setTypedId} error={errors.id} disabled={saved !== null} hint={saved ? "The id cannot be changed: every file names its account by it." : "Lowercase letters, digits and dashes. It cannot be changed later."} />
        </div>
        {account ? (
          <p className="text-sm text-muted-foreground">
            {canReveal
              ? "Leave a credential blank to keep the saved one. When an address changes, enter every credential again."
              : "To keep the saved credentials, leave them all blank. To change one, or an address, enter the full set again, with the analytics token if you use it."}
          </p>
        ) : null}
        {fields.map((field) => (
          <Field
            key={field.name}
            name={field.name}
            label={field.label}
            type={field.secret ? "password" : "text"}
            optional={!field.required}
            hint={field.hint}
            value={values[field.name] ?? ""}
            onChange={set(field.name)}
            error={errors[field.name]}
            placeholder={account?.secrets.some((secret) => secret.name === field.name && secret.saved) ? "Saved" : undefined}
          />
        ))}
        {isCloudinary ? null : (
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            The bucket needs a CORS rule that allows PUT, with the Content-Type header, from <span className="font-mono text-foreground">{siteOrigin}</span>. Without it, browsers cannot upload.
          </p>
        )}
      </fieldset>

      <div className={fieldPairClass}>
        <Field name="storageCapBytes" label="Storage cap in GB" optional value={caps.storage} onChange={(storage) => setCaps({ ...caps, storage })} error={errors.storageCapBytes} hint="New files go to another account from 95% of the cap. Blank: no cap." />
        {isCloudinary ? (
          <Field
            name="creditCap"
            label="Monthly credit cap"
            optional
            value={caps.credits}
            onChange={(credits) => setCaps({ ...caps, credits })}
            error={errors.creditCap}
            hint={account ? "Blank: no cap." : "Blank: the credits of the plan, once Cloudinary reports them."}
          />
        ) : null}
      </div>

      {failed ? (
        <Notice tone="warning" title={<p className="font-semibold">Saved, but the connection test failed</p>}>
          <p>The test stopped because {stepText(failed.step)}.</p>
          <p>The account stays out of the upload chain until a test passes.</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" onClick={() => void testAgain()} aria-disabled={busy || undefined} className={cn(buttonVariants.small, waiting)}>
              Test again
            </button>
            <button type="button" onClick={() => onClose(id)} aria-disabled={busy || undefined} className={cn(buttonVariants.small, waiting)}>
              Keep it anyway
            </button>
          </div>
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {/* aria-disabled, not disabled: focus stays on the button while it works. */}
        <button type="submit" aria-disabled={busy || undefined} className={cn(buttonVariants.primary, waiting)}>
          {busy ? "Working..." : keyMissing ? "Save caps" : connects ? "Save and test" : "Save"}
        </button>
        <button type="button" onClick={() => onClose(saved)} aria-disabled={busy || undefined} className={cn(buttonVariants.secondary, waiting)}>
          {saved && !account ? "Close" : "Cancel"}
        </button>
      </div>
    </form>
  );
}

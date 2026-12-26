"use client";

import ActionForm, { Field } from "@/components/admin/ui/ActionForm";
import { updateEmailRoutingAction } from "@/lib/actions/settings";
import type { EmailRouting } from "@/lib/settings/schema";
import { fieldClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";

import { SaveBar, SwitchRow } from "./SettingsFields";

const PROVIDERS = [
  { value: "brevo-api", label: "Brevo API" },
  { value: "resend", label: "Resend" },
  { value: "brevo-smtp", label: "Brevo SMTP" },
] as const;

function ProviderSelect({ name, label, value, hint }: { name: string; label: string; value: string | undefined; hint: string }) {
  return (
    // The hint sits outside the label: inside, it became part of the select's name.
    <div>
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={name}
        name={name}
        defaultValue={value ?? "default"}
        aria-describedby={`${name}-hint`}
        className={cn(fieldClass, "mt-1.5")}
      >
        <option value="default">Default order</option>
        {PROVIDERS.map((provider) => (
          <option key={provider.value} value={provider.value}>
            {provider.label}
          </option>
        ))}
      </select>
      <span id={`${name}-hint`} className="mt-1 block text-xs text-muted-foreground">
        {hint}
      </span>
    </div>
  );
}

/** `copyRecipients`: how many addresses EMAIL_CC holds (the addresses stay on the server). */
export default function EmailRoutingForm({ value, copyRecipients }: { value: EmailRouting; copyRecipients: number }) {
  return (
    <ActionForm action={updateEmailRoutingAction} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 s640:grid-cols-2">
        <ProviderSelect
          name="primaryProvider"
          label="Primary provider"
          value={value.providerOrder?.[0]}
          hint="Tried first. On failure or at the daily limit, the next one is tried."
        />
        <ProviderSelect
          name="secondaryProvider"
          label="Secondary provider"
          value={value.providerOrder?.[1]}
          hint="Default order: Brevo API, Resend, then Brevo SMTP. Unconfigured providers are skipped."
        />
      </div>
      <div className="grid grid-cols-1 gap-5 s640:grid-cols-2">
        <Field label="Inbox email (optional override)" name="inboxEmail" type="email" defaultValue={value.inboxEmail} />
        <Field label="Notification email (optional override)" name="notificationEmail" type="email" defaultValue={value.notificationEmail} />
      </div>
      <SwitchRow
        name="autoReplyEnabled"
        label="Send an automatic reply to contact form submissions"
        hint="A short email that says the message arrived."
        on={value.autoReplyEnabled}
      />
      {/* A disabled box posts nothing; keep the saved choice for when EMAIL_CC is set. */}
      {copyRecipients === 0 && value.authCopyEnabled !== false ? <input type="hidden" name="authCopyEnabled" value="on" /> : null}
      <SwitchRow
        name="authCopyEnabled"
        label="Copy account emails (invitations, new accounts, password resets) to EMAIL_CC"
        hint={
          copyRecipients === 0
            ? "Set EMAIL_CC to one or more addresses to use this."
            : `Goes to ${copyRecipients} address${copyRecipients === 1 ? "" : "es"}. The copy never includes the link: only the recipient can use it.`
        }
        on={value.authCopyEnabled !== false}
        disabled={copyRecipients === 0}
      />
      <SaveBar>Save email routing</SaveBar>
    </ActionForm>
  );
}

"use client";

import { useState } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { ConfirmSubmitButton, Field, SubmitButton, useActionResult } from "@/components/admin/ui/ActionForm";
import CopyField from "@/components/admin/ui/CopyField";
import { fieldClass } from "@/components/admin/ui/styles";
import { createFeedbackInviteAction, renewFeedbackInviteAction, revokeFeedbackInviteAction } from "@/lib/actions/feedback-invites";
import type { ActionState } from "@/lib/actions/state";
import { FEEDBACK_INVITE_DAYS, FEEDBACK_INVITE_NOTE_MAX } from "@/lib/feedback/limits";

/** The link from the last invite this form made; the server returns it once. */
function InviteLink() {
  const { link } = useActionResult();
  if (!link) return null;
  return (
    <CopyField
      value={link}
      label="Invite link"
      hint={`Shown only now. Works once and lasts ${FEEDBACK_INVITE_DAYS} days.`}
      autoCopy
      className="rounded-md border border-border bg-muted/30 p-3 animate-[admin-rise_200ms_var(--ease-out)] motion-reduce:animate-none"
    />
  );
}

export function FeedbackInviteForm({ services }: { services: Array<{ id: string; name: string }> }) {
  return (
    <ActionForm action={createFeedbackInviteAction} className="space-y-4">
      <Field label="Name" name="name" autoComplete="off" required maxLength={120} hint="They see it in the greeting." />
      <Field label="Email (optional)" name="email" type="email" inputMode="email" autoComplete="off" maxLength={254} />
      {services.length > 0 ? (
        <div>
          <label htmlFor="invite-service" className="text-sm font-medium">
            Service (optional)
          </label>
          <select id="invite-service" name="serviceGroupId" defaultValue="" className={`${fieldClass} mt-1.5`}>
            <option value="">They choose</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <Field label="Note (optional)" name="note" multiline maxLength={FEEDBACK_INVITE_NOTE_MAX} hint={`Shown above the form and in the email. Up to ${FEEDBACK_INVITE_NOTE_MAX} characters.`} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="notify" value="1" className="mt-0.5 size-4 accent-primary" />
        <span>
          Email the link to them
          <span className="block text-xs text-muted-foreground">Sent once, with no reminders. Leave off to share the link yourself.</span>
        </span>
      </label>
      <SubmitButton pendingLabel="Creating…">Create invite</SubmitButton>
      <InviteLink />
    </ActionForm>
  );
}

/** For an unused invite: a fresh link to copy (the old one stops working), or revoke an Open one. */
export function FeedbackInviteRowActions({ id, name, open }: { id: string; name: string; open: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const onResult = (state: ActionState) => {
    if (state.ok && state.link) setLink(state.link);
  };
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <ActionForm action={renewFeedbackInviteAction} showMessage={false} onResult={onResult}>
          <input type="hidden" name="id" value={id} />
          <ConfirmSubmitButton variant="small" pendingLabel="Making…" confirmMessage={`Make a new link for ${name}? Any link they already have stops working.`}>
            <Icon name="link" className="size-3.5" />
            New link
          </ConfirmSubmitButton>
        </ActionForm>
        {open ? (
          <ActionForm action={revokeFeedbackInviteAction} showMessage={false} removesItself>
            <input type="hidden" name="id" value={id} />
            <ConfirmSubmitButton variant="smallDanger" pendingLabel="Revoking…" confirmMessage={`Revoke the invite for ${name}? Their link stops working.`}>
              Revoke
            </ConfirmSubmitButton>
          </ActionForm>
        ) : null}
      </div>
      {open && link ? <CopyField value={link} label={`New link for ${name}`} hint="Shown only now." autoCopy className="w-full min-w-64 text-left" /> : null}
    </div>
  );
}

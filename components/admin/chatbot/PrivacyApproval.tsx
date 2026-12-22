"use client";

import { useState, useTransition } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import TypedConfirm from "@/components/admin/ui/TypedConfirm";
import { clearWordingLiveAction, recordWordingLiveAction, startDeletionAction } from "@/lib/actions/chatbot-privacy";
import type { ActionState } from "@/lib/actions/state";
import { toast } from "@/lib/admin/toast";
import { CONVERSATION_KEEP_DAYS, startDeletionText, WORDING_LIVE_TEXT } from "@/lib/chatbot/privacy-text";

const day = (iso: string) => iso.slice(0, 10);

/** The developer-only privacy approval: record the wording, start deletion, or clear both (#178). */
export default function PrivacyApproval({
  wordingLiveAt,
  deletionStartedAt,
  expired,
}: {
  wordingLiveAt: string | null;
  deletionStartedAt: string | null;
  /** Conversations past the keep period and not linked to a lead, now. */
  expired: number;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const deleting = wordingLiveAt !== null && deletionStartedAt !== null;

  const submit = (action: (typed: string) => Promise<ActionState>) => (typed: string) =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await action(typed);
        if (result.message) toast.success(result.message);
        setError(result.error);
      } catch {
        setError("Something went wrong. Reload the page to see the current state.");
      }
    });

  return (
    <div className="space-y-6">
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{wordingLiveAt ? `Privacy wording recorded as live on ${day(wordingLiveAt)} (UTC).` : "Privacy wording not recorded as live."}</li>
        <li>{deleting ? `Deletion on since ${day(deletionStartedAt)} (UTC).` : "Deletion is off."}</li>
        <li>
          Conversations past {CONVERSATION_KEEP_DAYS} days and not linked to a lead: {expired}.
        </li>
      </ul>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {!wordingLiveAt ? (
        <TypedConfirm
          key="record"
          expected={WORDING_LIVE_TEXT}
          fieldLabel="Confirm that the new wording is live"
          actionLabel="Record as live"
          pendingLabel="Recording…"
          explanation="Do this only after the approved wording is published on /privacy. It allows weekly drafting and AI-written lead drafts to be switched on. It deletes nothing."
          pending={pending}
          onConfirm={submit(recordWordingLiveAction)}
        />
      ) : null}

      {wordingLiveAt && !deleting ? (
        <TypedConfirm
          key="start"
          expected={startDeletionText(expired)}
          fieldLabel="Confirm the first deletion"
          actionLabel="Start deletion"
          pendingLabel="Starting…"
          explanation={`The first deletion removes ${expired} conversation${expired === 1 ? "" : "s"} and all their messages, plus any that pass ${CONVERSATION_KEEP_DAYS} days before it runs. After that the daily job deletes every conversation that passes ${CONVERSATION_KEEP_DAYS} days. This cannot be undone. Conversations linked to a lead are kept.`}
          pending={pending}
          onConfirm={submit(startDeletionAction)}
        />
      ) : null}

      {wordingLiveAt ? (
        <ActionForm action={clearWordingLiveAction}>
          <ConfirmSubmitButton
            variant="secondary"
            pendingLabel="Clearing..."
            confirmMessage="Clear the privacy record? Deletion, weekly drafting and AI-written lead drafts stop. Conversations already deleted do not come back."
          >
            Clear the record
          </ConfirmSubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

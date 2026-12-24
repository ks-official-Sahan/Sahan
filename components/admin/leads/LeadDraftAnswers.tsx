import Link from "next/link";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { badgeClass, buttonVariants, cardClass, linkClass } from "@/components/admin/ui/styles";
import { proposeDraftFromLeadAction } from "@/lib/actions/chatbot-ai-uses";
import { formatDateTime } from "@/lib/admin/format";
import type { DraftAnswerRow } from "@/lib/data/draft-answers";

const STATES: Record<string, string> = { waiting: "Waiting", approved: "Approved", dismissed: "Dismissed" };

/** Shows whether a lead was used for a Draft answer, and starts one. */
export default function LeadDraftAnswers({
  inquiryId,
  drafts,
  canTrain,
  canPropose,
}: {
  inquiryId: string;
  drafts: Pick<DraftAnswerRow, "id" | "state" | "createdAt">[];
  /** Without the training permission the lead still shows that it was used. */
  canTrain: boolean;
  /** The AI may propose one: switched on, approved, and a lead from the contact form. */
  canPropose: boolean;
}) {
  if (!canTrain && drafts.length === 0) return null;
  return (
    <section aria-labelledby="lead-draft-answers" className={cardClass}>
      <h2 id="lead-draft-answers" className="mb-2 text-base font-medium">
        Draft answer
      </h2>
      {drafts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Not used yet. When you write one, you start with an empty question and answer: nothing is copied from this lead.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {drafts.map((draft) => (
            <li key={draft.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Used for a draft answer, {formatDateTime(draft.createdAt)}</span>
              <span className={badgeClass}>{STATES[draft.state] ?? draft.state}</span>
              {canTrain ? (
                <Link href={`/admin/chatbot/improvements/${draft.id}`} className={linkClass}>
                  Open
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canTrain ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`/admin/chatbot/improvements/new?lead=${inquiryId}`} className={buttonVariants.small}>
            Write a draft answer
          </Link>
        </div>
      ) : null}
      {canPropose ? (
        <ActionForm action={proposeDraftFromLeadAction} className="mt-4 space-y-2">
          <input type="hidden" name="lead" value={inquiryId} />
          <p className="text-xs text-muted-foreground">
            The AI gets this lead&apos;s text with names, contact and company details removed. The removal is automatic and may miss something. The draft waits for approval.
          </p>
          <SubmitButton variant="secondary" pendingLabel="Proposing...">
            Propose with AI
          </SubmitButton>
        </ActionForm>
      ) : null}
    </section>
  );
}

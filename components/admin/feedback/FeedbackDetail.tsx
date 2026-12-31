"use client";

import { useRouter } from "next/navigation";

import ActionForm, { ConfirmSubmitButton, Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, cardClass, fieldClass, formAsideClass } from "@/components/admin/ui/styles";
import { deleteFeedbackAction, setFeedbackFeaturedAction, setFeedbackStatusAction, updateFeedbackAvatarAction, updateFeedbackRoleLineAction } from "@/lib/actions/feedback";
import type { ActionState } from "@/lib/actions/state";
import { formatDateTime } from "@/lib/admin/format";
import type { FeedbackEmailState, FeedbackRow, FeedbackStatus } from "@/lib/data/feedback";
import { cn } from "@/lib/utils";
import FeedbackAvatar from "./FeedbackAvatar";

const STATUS_BADGE: Record<FeedbackStatus, string> = { PENDING: badgeWarningClass, APPROVED: badgeSuccessClass, REJECTED: badgeClass };
const STATUS_LABEL: Record<FeedbackStatus, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };

const EMAIL_LABEL = {
  notifyStatus: "Moderator alert",
  thanksStatus: "Thank-you email to writer",
  approvedEmailStatus: "Approved email to writer",
} as const;

function EmailStatus({ value }: { value: FeedbackEmailState | null }) {
  if (value === "SENT") return <span className={badgeSuccessClass}>Sent</span>;
  if (value === "FAILED") return <span className={badgeDangerClass}>Failed</span>;
  if (value === "PENDING") return <span className={badgeWarningClass}>Pending</span>;
  return (
    <span className="text-muted-foreground">
      —<span className="sr-only"> Not sent</span>
    </span>
  );
}

interface FeedbackDetailProps {
  row: FeedbackRow;
  canModerate: boolean;
}

function FeedbackDetail({ row, canModerate }: FeedbackDetailProps) {
  const router = useRouter();
  // removesItself: the row leaves the page on success, so the redirect happens here.
  const deleteAndLeave = async (previous: ActionState, formData: FormData) => {
    const result = await deleteFeedbackAction(previous, formData);
    if (result.ok) router.replace("/admin/feedback");
    return result;
  };

  const ratingLabel = row.rating !== null ? `Rated ${row.rating} of 5` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/admin/feedback", label: "Feedback" }}
        title={row.name}
        meta={
          <>
            <span className={STATUS_BADGE[row.status]}>{STATUS_LABEL[row.status]}</span>
            {row.invited ? <span className={badgeClass}>Invited</span> : null}
          </>
        }
        description={row.roleLine ?? undefined}
        actions={
          <a href={`mailto:${encodeURIComponent(row.email)}`} className="inline-flex h-11 items-center rounded-full border border-input bg-card px-5 text-sm font-semibold hover:border-foreground/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Reply by email
          </a>
        }
      />

      <div className={formAsideClass}>
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="feedback-message-heading" className={cn(cardClass, "space-y-4")}>
            <div className="flex items-start gap-4">
              <FeedbackAvatar name={row.name} url={row.avatarUrl} className="size-14" />
              <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-2 text-sm s640:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Email</dt>
                  <dd className="break-all font-medium">{row.email}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Service</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]">{row.serviceName ?? "Not given"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Rating</dt>
                  <dd className="font-medium">
                    {row.rating !== null ? (
                      <span role="img" aria-label={ratingLabel ?? undefined} className="tabular-nums">
                        ★ {row.rating}/5
                      </span>
                    ) : (
                      "Not given"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Submitted</dt>
                  <dd>
                    <time dateTime={row.createdAt.toISOString()}>{formatDateTime(row.createdAt)}</time>
                  </dd>
                </div>
              </dl>
            </div>
            <h2 id="feedback-message-heading" className="sr-only">
              Message
            </h2>
            {/* Plain text only: the writer's words are never rendered as HTML. */}
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[0.9375rem] leading-relaxed">{row.message}</p>
          </section>

          <section aria-labelledby="feedback-history-heading" className={cn(cardClass, "space-y-4")}>
            <h2 id="feedback-history-heading" className="text-base font-semibold">
              Status history
            </h2>
            <ul className="space-y-2 text-sm">
              {row.approvedAt ? (
                <li>
                  Approved by {row.approvedByName ?? "a removed user"} at {formatDateTime(row.approvedAt)}
                </li>
              ) : null}
              {row.rejectedAt ? (
                <li>
                  Rejected by {row.rejectedByName ?? "a removed user"} at {formatDateTime(row.rejectedAt)}
                </li>
              ) : null}
              {!row.approvedAt && !row.rejectedAt ? <li className="text-muted-foreground">Not reviewed yet.</li> : null}
            </ul>

            <h3 className="pt-2 text-sm font-semibold">Email delivery</h3>
            <dl className="grid grid-cols-1 gap-2 text-sm s640:grid-cols-2">
              {(Object.keys(EMAIL_LABEL) as Array<keyof typeof EMAIL_LABEL>).map((field) => (
                <div key={field} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2">
                  <dt className="text-muted-foreground">{EMAIL_LABEL[field]}</dt>
                  <dd>
                    <EmailStatus value={row[field]} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {canModerate ? (
          <aside aria-label="Moderation" className="space-y-6">
            <section aria-labelledby="feedback-moderate-heading" className={cn(cardClass, "space-y-4")}>
              <h2 id="feedback-moderate-heading" className="text-base font-semibold">
                Moderation
              </h2>
              <div className="flex flex-wrap gap-2">
                {row.status !== "APPROVED" ? (
                  <ActionForm action={setFeedbackStatusAction} removesItself className="flex">
                    <input type="hidden" name="id" value={row.id} />
                    <SubmitButton name="status" value="APPROVED" variant="primary" pendingLabel="Approving…">
                      Approve
                    </SubmitButton>
                  </ActionForm>
                ) : null}
                {row.status !== "REJECTED" ? (
                  <ActionForm action={setFeedbackStatusAction} removesItself className="flex">
                    <input type="hidden" name="id" value={row.id} />
                    <SubmitButton name="status" value="REJECTED" variant="secondary" pendingLabel="Rejecting…">
                      Reject
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
              {row.status === "APPROVED" ? (
                <ActionForm action={setFeedbackFeaturedAction} className="flex">
                  <input type="hidden" name="id" value={row.id} />
                  <input type="hidden" name="featured" value={row.featured ? "false" : "true"} />
                  <SubmitButton variant="secondary" pendingLabel="Saving…">
                    {row.featured ? "Unfeature" : "Feature on site"}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </section>

            <section aria-labelledby="feedback-role-heading" className={cn(cardClass, "space-y-4")}>
              <h2 id="feedback-role-heading" className="text-base font-semibold">
                Role line
              </h2>
              <ActionForm action={updateFeedbackRoleLineAction} className="space-y-3">
                <input type="hidden" name="id" value={row.id} />
                <Field label="Role line" name="roleLine" defaultValue={row.roleLine ?? ""} hint="Shown under the name, e.g. Product lead, Acme." />
                <SubmitButton variant="secondary" pendingLabel="Saving…">
                  Save role line
                </SubmitButton>
              </ActionForm>
            </section>

            <section aria-labelledby="feedback-avatar-heading" className={cn(cardClass, "space-y-4")}>
              <h2 id="feedback-avatar-heading" className="text-base font-semibold">
                Photo
              </h2>
              <ActionForm action={updateFeedbackAvatarAction} className="space-y-3">
                <input type="hidden" name="id" value={row.id} />
                <label htmlFor="feedback-avatar" className="block text-sm font-medium">
                  Replace photo
                </label>
                <input
                  id="feedback-avatar"
                  type="file"
                  name="avatar"
                  accept="image/jpeg,image/png,image/webp"
                  className={cn(fieldClass, "h-auto py-2 file:mr-3 file:rounded-full file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm")}
                />
                <p className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 2 MB.</p>
                <SubmitButton variant="secondary" pendingLabel="Uploading…">
                  Upload photo
                </SubmitButton>
              </ActionForm>
              {row.avatarUrl ? (
                // No file posted: the action removes the photo.
                <ActionForm action={updateFeedbackAvatarAction}>
                  <input type="hidden" name="id" value={row.id} />
                  <ConfirmSubmitButton variant="smallDanger" pendingLabel="Removing…" confirmMessage="Remove this photo?">
                    Remove photo
                  </ConfirmSubmitButton>
                </ActionForm>
              ) : null}
            </section>

            <section aria-labelledby="feedback-delete-heading" className={cn(cardClass, "space-y-4")}>
              <h2 id="feedback-delete-heading" className="text-base font-semibold">
                Delete
              </h2>
              <p className="text-sm text-muted-foreground">Moves this feedback to Trash. You can restore it from there.</p>
              <ActionForm action={deleteAndLeave} removesItself>
                <input type="hidden" name="id" value={row.id} />
                <ConfirmSubmitButton variant="danger" pendingLabel="Deleting…" confirmMessage={`Move feedback from ${row.name} to Trash?`}>
                  Move to Trash
                </ConfirmSubmitButton>
              </ActionForm>
            </section>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

export default FeedbackDetail;

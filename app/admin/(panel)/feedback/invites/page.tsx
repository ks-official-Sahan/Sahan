import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { FeedbackInviteForm, FeedbackInviteRowActions } from "@/components/admin/feedback/InviteForms";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, badgeWarningClass, buttonVariants, cardClass, linkClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { inviteStatus, type FeedbackInviteRow, type FeedbackInviteStatus } from "@/lib/data/feedback-invites";
import { FEEDBACK_INVITE_DAYS } from "@/lib/feedback/limits";
import FeedbackInvitesSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Feedback invites" };

const PAGE_SIZE = 25;
const INVITES_PATH = "/admin/feedback/invites";

const STATUS: Record<FeedbackInviteStatus, { label: string; badge: string }> = {
  OPEN: { label: "Open", badge: badgeWarningClass },
  USED: { label: "Used", badge: badgeSuccessClass },
  EXPIRED: { label: "Expired", badge: badgeClass },
  REVOKED: { label: "Revoked", badge: badgeClass },
};

/** The one date that matters for its status. */
function when(row: FeedbackInviteRow, status: FeedbackInviteStatus): string {
  if (status === "USED") return `Used ${formatDateTime(row.usedAt)}`;
  if (status === "REVOKED") return `Revoked ${formatDateTime(row.revokedAt)}`;
  return `${status === "OPEN" ? "Expires" : "Expired"} ${formatDateTime(row.expiresAt)}`;
}

interface PageProps {
  searchParams: Promise<{ page?: string | string[] }>;
}

async function FeedbackInvitesContent({ searchParams }: PageProps) {
  await requirePermission("feedback:approve");
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String((await searchParams).page ?? "1"), 10) || 1));
  const [{ rows, total }, services] = await Promise.all([repos.feedbackInvites.list({ take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }), repos.serviceGroups.listForAdmin()]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const now = new Date();

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: "/admin/feedback", label: "Feedback" }}
        title="Feedback invites"
        description={`Ask one person for Feedback with their own link. It works once and ends after ${FEEDBACK_INVITE_DAYS} days.`}
      />
      <div className="grid items-start gap-6 s1280:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section aria-labelledby="new-invite-heading" className={cardClass}>
          <h2 id="new-invite-heading" className="mb-4 text-base font-semibold">
            New invite
          </h2>
          <FeedbackInviteForm services={services.map(({ id, name }) => ({ id, name }))} />
        </section>

        <section aria-labelledby="invites-heading" className="min-w-0 space-y-3">
          <h2 id="invites-heading" className="text-base font-semibold">
            Invites
          </h2>
          {rows.length === 0 ? (
            <EmptyState title={total === 0 ? "No invites yet" : "Nothing on this page"} description={total === 0 ? "Make a link for a client you enjoyed working with." : undefined} />
          ) : (
            <div className={tableFrameClass}>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/40">
                  <tr>
                    <th scope="col" className={thClass}>
                      Person
                    </th>
                    <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                      Status
                    </th>
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((row) => {
                    const status = inviteStatus(row, now);
                    const state = (
                      <>
                        <span className={STATUS[status].badge}>{STATUS[status].label}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{when(row, status)}</span>
                      </>
                    );
                    return (
                      <tr key={row.id}>
                        <td className={`${tdClass} [overflow-wrap:anywhere]`}>
                          <span className="font-medium">{row.name}</span>
                          <span className="block text-xs text-muted-foreground">{[row.email, row.serviceName].filter(Boolean).join(" · ") || "No email given"}</span>
                          <span className="mt-2 block s640:hidden">{state}</span>
                        </td>
                        <td className={`${tdClass} hidden s640:table-cell`}>{state}</td>
                        <td className={`${tdClass} text-right`}>
                          {row.feedbackId ? (
                            <Link href={`/admin/feedback/${row.feedbackId}`} className={linkClass} aria-label={`Read the feedback from ${row.name}`}>
                              Read feedback
                            </Link>
                          ) : status === "OPEN" || status === "EXPIRED" ? (
                            <FeedbackInviteRowActions id={row.id} name={row.name} open={status === "OPEN"} />
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 ? (
            <nav aria-label="Invite pages" className="flex items-center justify-end gap-2">
              {page > 1 ? (
                <Link href={`${INVITES_PATH}?page=${Math.min(pages, page - 1)}`} className={buttonVariants.small}>
                  Previous
                </Link>
              ) : null}
              <span className="px-1 text-sm tabular-nums">
                {page} of {pages}
              </span>
              {page < pages ? (
                <Link href={`${INVITES_PATH}?page=${page + 1}`} className={buttonVariants.small}>
                  Next
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default function FeedbackInvitesPage(props: PageProps) {
  return (
    <Suspense fallback={<FeedbackInvitesSkeleton />}>
      <FreshState>
        <FeedbackInvitesContent {...props} />
      </FreshState>
    </Suspense>
  );
}

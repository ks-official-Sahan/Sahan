import type { Metadata } from "next";
import { notFound } from "next/navigation";

import DeliveryStatusBadge from "@/components/admin/email/DeliveryStatusBadge";
import { attemptHint } from "@/lib/email/attempt-hint";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import EmailDetailSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Email" };

const ID = /^[a-z0-9]{1,40}$/;

async function EmailDetailPageContent({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("viewEmails");
  const { id } = await params;
  if (!ID.test(id)) notFound();
  const delivery = await repos.emailDeliveries.find(id);
  if (!delivery) notFound();

  return (
    <div className="space-y-8">
      <PageHeader
        title={delivery.subject}
        back={{ href: "/admin/emails", label: "Emails" }}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <DeliveryStatusBadge status={delivery.status} />
            <span className={badgeClass}>{delivery.category}</span>
          </span>
        }
      />

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm s640:max-w-3xl s640:grid-cols-[10rem_1fr]">
        <dt className="text-muted-foreground">To</dt>
        <dd className="break-all">{delivery.recipient}</dd>
        <dt className="text-muted-foreground">Sent</dt>
        <dd className="tabular-nums">{formatDateTime(delivery.createdAt)}</dd>
        <dt className="text-muted-foreground">Provider message id</dt>
        <dd className="break-all font-mono text-xs">{delivery.providerMessageId ?? "None"}</dd>
        {delivery.ref ? (
          <>
            <dt className="text-muted-foreground">About</dt>
            <dd className="font-mono text-xs">{delivery.ref}</dd>
          </>
        ) : null}
        {delivery.errorClass ? (
          <>
            <dt className="text-muted-foreground">Error</dt>
            <dd className="font-mono text-xs">{delivery.errorClass}</dd>
          </>
        ) : null}
      </dl>

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="attempts-heading">
        <h2 id="attempts-heading" className="text-base font-semibold">
          Providers tried
        </h2>
        {delivery.attempts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No provider was tried.</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {delivery.attempts.map((attempt, index) => (
              <li key={`${attempt.provider}-${index}`}>
                <div className="flex flex-wrap gap-2">
                  <span className="font-medium">
                    {index + 1}. {attempt.provider}
                  </span>
                  <span className={attempt.ok ? "text-success" : "text-destructive"}>
                    {attempt.ok ? "accepted" : (attempt.errorClass ?? "failed")}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{attempt.ms} ms</span>
                </div>
                {attempt.ok || !attemptHint(attempt.errorClass) ? null : (
                  <p className="max-w-[70ch] text-xs text-muted-foreground">{attemptHint(attempt.errorClass)}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3 border-t border-border pt-8" aria-labelledby="events-heading">
        <h2 id="events-heading" className="text-base font-semibold">
          Events
        </h2>
        {delivery.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No webhook events yet.</p>
        ) : (
          <ol className="space-y-3 border-l border-border pl-4 text-sm">
            {delivery.events.map((event) => (
              <li key={event.id} className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <DeliveryStatusBadge status={event.status} />
                  <code className="font-mono text-xs">{event.type}</code>
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">{formatDateTime(event.at)}</p>
                {event.detail ? <p className="text-xs">{event.detail}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export default function EmailDetailPage(props: Parameters<typeof EmailDetailPageContent>[0]) {
  return (
    <Suspense fallback={<EmailDetailSkeleton />}>
      <FreshState>
        <EmailDetailPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

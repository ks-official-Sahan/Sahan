import type { Metadata } from "next";

import { CreateWebhookForm, EndpointActions, RetryDeliveryForm } from "@/components/admin/webhooks/WebhookForms";
import EmptyState from "@/components/admin/ui/EmptyState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { formatDateTime, relativeTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { env } from "@/lib/env";
import { MAX_ENDPOINTS } from "@/lib/webhooks/policy";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Webhooks" };

const DELIVERIES_SHOWN = 50;

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

const STATUS_LABEL = { PENDING: "Pending", DELIVERED: "Delivered", FAILED: "Failed" } as const;

const STATUS_CLASS = {
  PENDING: badgeWarningClass,
  DELIVERED: badgeSuccessClass,
  FAILED: badgeDangerClass,
} as const;

async function WebhooksPageContent() {
  await requirePermission("manageWebhooks");
  const nowMs = clock();
  const [endpoints, deliveries] = await Promise.all([repos.webhooks.listEndpoints(), repos.webhooks.listDeliveries(DELIVERIES_SHOWN)]);
  const configured = Boolean(env.INTERNAL_SIGNING_SECRET);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Webhooks"
        description={
          <>
            Signed POST requests to your own services when site content changes. Each request carries an <code className="font-mono text-xs">X-Sahan-Signature</code> and an{" "}
            <code className="font-mono text-xs">Idempotency-Key</code>; see docs/headless-api.md for how to check them.
          </>
        }
      />

      {!configured ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          INTERNAL_SIGNING_SECRET is not set on the server, so nothing can be signed or sent.
        </p>
      ) : null}

      <section className="space-y-4" aria-labelledby="endpoints-heading">
        <h2 id="endpoints-heading" className="text-base font-semibold">
          Endpoints
        </h2>
        {endpoints.length === 0 ? (
          <EmptyState title="No endpoints yet" description="Add one below to start receiving events." />
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card px-5">
            {endpoints.map((endpoint) => (
              <li key={endpoint.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-medium">{endpoint.url}</span>
                  <span className={endpoint.active ? badgeSuccessClass : badgeClass}>{endpoint.active ? "On" : "Off"}</span>
                </div>
                {endpoint.description ? <p className="text-sm text-muted-foreground">{endpoint.description}</p> : null}
                <p className="text-xs text-muted-foreground">Events: {endpoint.events.length === 0 ? "all" : endpoint.events.join(", ")}</p>
                <EndpointActions id={endpoint.id} active={endpoint.active} url={endpoint.url} />
              </li>
            ))}
          </ul>
        )}
        {endpoints.length < MAX_ENDPOINTS ? (
          <details>
            <summary className="admin-disclosure text-sm">Add an endpoint</summary>
            <div className="mt-4 max-w-3xl">
              <CreateWebhookForm />
            </div>
          </details>
        ) : null}
      </section>

      <section className="space-y-4" aria-labelledby="deliveries-heading">
        <h2 id="deliveries-heading" className="text-base font-semibold">
          Recent deliveries
        </h2>
        {deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <div className={tableFrameClass}>
            <table className={tableClass}>
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>When</th>
                  <th scope="col" className={thClass}>Event</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Endpoint</th>
                  <th scope="col" className={thClass}>Status</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>Detail</th>
                  <th scope="col" className={thClass}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {deliveries.map((delivery) => (
                  <tr key={delivery.id} className="align-top hover:bg-muted/30">
                    <td className={`${tdClass} tabular-nums hidden s640:table-cell`} title={formatDateTime(delivery.createdAt)}>{relativeTime(delivery.createdAt, nowMs)}</td>
                    <td className={tdClass}><code className="font-mono text-xs">{delivery.event}</code><span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{relativeTime(delivery.createdAt, nowMs)} · {delivery.endpointUrl}</span>{delivery.lastError ? <span className="mt-0.5 block break-words text-xs text-muted-foreground s640:hidden">{delivery.lastError}</span> : null}</td>
                    <td className={`${tdClass} max-w-[16rem] truncate hidden s640:table-cell`} title={delivery.endpointUrl}>{delivery.endpointUrl}</td>
                    <td className={tdClass}>
                      <span className={STATUS_CLASS[delivery.status]}>{STATUS_LABEL[delivery.status]}</span>
                      <span className="block text-xs text-muted-foreground">
                        {delivery.attempts} {delivery.attempts === 1 ? "attempt" : "attempts"}
                      </span>
                    </td>
                    <td className={`${tdClass} max-w-[18rem] text-xs text-muted-foreground hidden s640:table-cell`}>
                      {delivery.responseStatus ? `HTTP ${delivery.responseStatus}. ` : ""}
                      {delivery.lastError ?? ""}
                      {delivery.status === "PENDING" && delivery.nextAttemptAt ? ` Next try ${formatDateTime(delivery.nextAttemptAt)}.` : ""}
                    </td>
                    <td className={`${tdClass} text-right`}>{delivery.status !== "DELIVERED" ? <RetryDeliveryForm id={delivery.id} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function WebhooksPage() {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <WebhooksPageContent />
      </FreshState>
    </Suspense>
  );
}

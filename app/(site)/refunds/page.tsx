import Link from "next/link";

import LegalPage from "@/components/legal/LegalPage";
import { PageMetadata, Site } from "@/config/site";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata("/refunds", PageMetadata.refunds);

export default function RefundsPage() {
  return (
    <LegalPage id="refunds-title" title="Refund policy" summary="No payments are taken on this site, so there is nothing to refund here.">
      <h2>On this site</h2>
      <p>The site sells nothing and takes no payment. There are no subscriptions, trials or hidden fees.</p>

      <h2>Client projects</h2>
      <p>
        Each project has its own written agreement, made before any work or payment. That agreement sets the price, the payment
        schedule and what happens if the project is cancelled or a refund is due. The full price is agreed up front.
      </p>

      <h2>Questions</h2>
      <p>
        Email <a href={`mailto:${Site.email}`}>{Site.email}</a> about a payment or an agreement. See also the{" "}
        <Link href="/terms">terms of use</Link>.
      </p>
    </LegalPage>
  );
}

"use client";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { pingIndexNowAction, regenerateLlmsTxtAction, regenerateSitemapAction } from "@/lib/actions/seo";

/** Three independent actions: each has its own ActionForm so one failing
 * request never blocks or clears the others. */
export default function SeoToolsPanel({ indexNowConfigured }: { indexNowConfigured: boolean }) {
  return (
    <div className="flex flex-wrap gap-3">
      <ActionForm action={regenerateLlmsTxtAction} className="contents">
        <SubmitButton variant="secondary" pendingLabel="Regenerating...">
          Regenerate llms.txt
        </SubmitButton>
      </ActionForm>

      <ActionForm action={regenerateSitemapAction} className="contents">
        <SubmitButton variant="secondary" pendingLabel="Regenerating...">
          Regenerate sitemap
        </SubmitButton>
      </ActionForm>

      <ActionForm action={pingIndexNowAction} className="contents">
        <SubmitButton variant="secondary" pendingLabel="Pinging...">
          Ping IndexNow
        </SubmitButton>
      </ActionForm>

      {!indexNowConfigured ? (
        <p role="note" className="w-full rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <code className="font-mono text-xs">INDEXNOW_KEY</code> is not set. The ping button will fail until it is configured.
        </p>
      ) : null}
    </div>
  );
}

"use client";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import Notice from "@/components/admin/ui/Notice";
import { insetListClass } from "@/components/admin/ui/styles";
import { pingIndexNowAction, regenerateLlmsTxtAction, regenerateSitemapAction } from "@/lib/actions/seo";

const TOOLS = [
  { action: regenerateLlmsTxtAction, label: "Regenerate llms.txt", pending: "Regenerating...", text: "The plain summary of the site that AI tools read." },
  { action: regenerateSitemapAction, label: "Regenerate sitemap", pending: "Regenerating...", text: "The list of public pages that search engines read." },
  { action: pingIndexNowAction, label: "Ping IndexNow", pending: "Pinging...", text: "Tells Bing and indexnow.org about every public URL." },
] as const;

/** Three independent actions: each has its own ActionForm so one failing
 * request never blocks or clears the others. */
export default function SeoToolsPanel({ indexNowConfigured }: { indexNowConfigured: boolean }) {
  return (
    <div className="space-y-4">
      {!indexNowConfigured ? (
        <Notice tone="warning">
          <p>
            Ping IndexNow will fail: <code className="break-all font-mono text-xs">INDEXNOW_KEY</code> is not set.
          </p>
        </Notice>
      ) : null}
      <ul className={insetListClass}>
        {TOOLS.map(({ action, label, pending, text }) => (
          <li key={label} className="flex flex-col items-start gap-3 px-4 py-3.5 s480:flex-row s480:items-center s480:justify-between s480:gap-6">
            <p className="min-w-0 text-sm">{text}</p>
            <ActionForm action={action}>
              <SubmitButton variant="small" pendingLabel={pending}>
                {label}
              </SubmitButton>
            </ActionForm>
          </li>
        ))}
      </ul>
    </div>
  );
}

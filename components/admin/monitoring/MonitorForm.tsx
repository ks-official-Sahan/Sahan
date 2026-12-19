"use client";

import { useState } from "react";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import { fieldClass } from "@/components/admin/ui/styles";
import type { ActionState } from "@/lib/actions/state";
import type { MonitorKindValue } from "@/lib/data/monitoring";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export interface MonitorDefaults {
  id?: string;
  kind?: MonitorKindValue;
  name?: string;
  enabled?: boolean;
  config?: Record<string, unknown>;
}

const KIND_LABELS: Record<MonitorKindValue, string> = {
  HTTP: "HTTP (web address)",
  TCP: "TCP (host accepts connections)",
  DNS: "DNS (record resolves)",
  VERCEL: "Vercel (latest production deploy)",
  GITHUB_ACTIONS: "GitHub Actions (latest workflow run)",
};

const str = (config: Record<string, unknown> | undefined, key: string) => (config?.[key] == null ? "" : String(config[key]));

/** One Monitor form. The fields shown follow the chosen kind; the kind is fixed once saved. */
export default function MonitorForm({
  productId,
  defaults,
  action,
  submitLabel,
}: {
  productId: string;
  defaults?: MonitorDefaults;
  action: Action;
  submitLabel: string;
}) {
  const [kind, setKind] = useState<MonitorKindValue>(defaults?.kind ?? "HTTP");
  const config = defaults?.config;
  const isNew = !defaults?.id;
  const shows = (k: MonitorKindValue) => kind === k;

  return (
    <ActionForm action={action} className="grid gap-4 s640:grid-cols-2" closeOnSuccess>
      <input type="hidden" name="productId" value={productId} />
      {defaults?.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <Field label="Name" name="name" defaultValue={defaults?.name ?? ""} maxLength={100} required />
      <div>
        <label htmlFor={`kind-${productId}-${defaults?.id ?? "new"}`} className="text-sm font-medium">
          Kind
        </label>
        <select
          id={`kind-${productId}-${defaults?.id ?? "new"}`}
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as MonitorKindValue)}
          disabled={!isNew}
          className={`${fieldClass} mt-1.5`}
        >
          {(Object.keys(KIND_LABELS) as MonitorKindValue[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        {!isNew ? <input type="hidden" name="kind" value={kind} /> : null}
        <p className="mt-1 text-xs text-muted-foreground">The kind cannot change after the Monitor is created.</p>
      </div>

      {shows("HTTP") ? (
        <>
          <Field label="URL" name="url" defaultValue={str(config, "url")} placeholder="https://example.com" className="s640:col-span-2" />
          <Field label="Expected status (optional)" name="expectedStatus" defaultValue={str(config, "expectedStatus")} hint="Default: any status from 200 to 399." />
          <Field label="Keyword in body (optional)" name="keyword" defaultValue={str(config, "keyword")} hint="The first 256 KB of the page must contain it." />
        </>
      ) : null}

      {shows("TCP") ? (
        <>
          <Field label="Host" name="host" defaultValue={str(config, "host")} placeholder="example.com" />
          <Field label="Port" name="port" defaultValue={str(config, "port") || "443"} hint="Default 443." />
          <p className="text-xs text-muted-foreground s640:col-span-2">
            This is a TCP connect test, not a real ping. Serverless hosting cannot send ICMP, so the check measures whether the port accepts a connection.
          </p>
        </>
      ) : null}

      {shows("DNS") ? (
        <>
          <Field label="Name" name="dnsName" defaultValue={str(config, "name")} placeholder="example.com" />
          <div>
            <label htmlFor={`dnstype-${productId}-${defaults?.id ?? "new"}`} className="text-sm font-medium">
              Record type
            </label>
            <select
              id={`dnstype-${productId}-${defaults?.id ?? "new"}`}
              name="dnsType"
              defaultValue={str(config, "type") || "A"}
              className={`${fieldClass} mt-1.5`}
            >
              {["A", "AAAA", "CNAME", "MX", "TXT"].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <Field label="Expected value (optional)" name="expected" defaultValue={str(config, "expected")} hint="Must be one of the answers when set." className="s640:col-span-2" />
        </>
      ) : null}

      {shows("VERCEL") ? (
        <>
          <Field label="Project ID" name="projectId" defaultValue={str(config, "projectId")} hint="From the Vercel project settings." />
          <Field label="Team ID (optional)" name="teamId" defaultValue={str(config, "teamId")} />
          <p className="text-xs text-muted-foreground s640:col-span-2">The Vercel token is read from the server environment, never from this form.</p>
        </>
      ) : null}

      {shows("GITHUB_ACTIONS") ? (
        <>
          <Field label="Repository" name="repo" defaultValue={str(config, "repo")} placeholder="owner/name" />
          <Field label="Workflow file" name="workflow" defaultValue={str(config, "workflow")} placeholder="prod-deploy.yml" />
          <Field label="Branch (optional)" name="branch" defaultValue={str(config, "branch")} />
          <p className="text-xs text-muted-foreground s640:col-span-2">The GitHub token is read from the server environment, never from this form.</p>
        </>
      ) : null}

      <label className="flex items-center gap-2 text-sm s640:col-span-2">
        <input type="checkbox" name="enabled" defaultChecked={defaults?.enabled ?? true} className="size-6 rounded border-input s640:size-4" />
        Enabled
      </label>
      <div className="s640:col-span-2">
        <SubmitButton variant="secondary" pendingLabel="Saving...">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}


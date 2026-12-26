"use client";

import { useRef } from "react";

import ActionForm, { Field } from "@/components/admin/ui/ActionForm";
import Notice from "@/components/admin/ui/Notice";
import { insetListClass, textareaClass } from "@/components/admin/ui/styles";
import { updateIpAllowlistAction } from "@/lib/actions/settings";
import { formatDateTime } from "@/lib/admin/format";
import type { IpAllowlist } from "@/lib/settings/schema";
import { UNKNOWN_IP } from "@/lib/security/ip";
import { cn } from "@/lib/utils";

import { SaveBar, SwitchRow } from "./SettingsFields";

export interface KnownIp {
  ip: string;
  lastSeenAt: string | Date;
  userEmail: string;
}

export default function IpAllowlistForm({
  value,
  callerIp,
  knownIps = [],
}: {
  value: IpAllowlist;
  callerIp: string;
  knownIps?: KnownIp[];
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Appends an IP the textarea doesn't already have, uncontrolled (the ref
  // is the only source of truth, matching ActionForm's own uncontrolled
  // fields), so this never fights the form's restore-values-on-error logic.
  function addIp(ip: string) {
    const el = textareaRef.current;
    if (!el) return;
    const lines = el.value.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.includes(ip)) return;
    el.value = [...lines, ip].join("\n");
    // Set from code, so say it changed: SaveBar listens for this.
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
  }

  return (
    <ActionForm action={updateIpAllowlistAction} className="space-y-5">
      <SwitchRow
        name="enabled"
        label="Restrict /admin and /api/admin to these addresses"
        hint="Everyone else gets a page that does not exist. An enabled list that leaves out your own address is refused, so you cannot lock yourself out."
        on={value.enabled}
      />

      {callerIp === UNKNOWN_IP ? (
        <Notice tone="warning">
          <p>
            The list is not enforced here: this deployment cannot tell which address a request comes from. Deploy on Vercel, or set{" "}
            <code className="break-all font-mono text-xs">TRUSTED_PROXY_HOPS</code> behind your own proxy.
          </p>
        </Notice>
      ) : null}

      <div>
        <label htmlFor="ips" className="text-sm font-medium">
          Allowed IPs, IPv6 addresses or CIDR ranges (one per line)
        </label>
        <textarea
          ref={textareaRef}
          id="ips"
          name="ips"
          rows={5}
          defaultValue={value.ips.join("\n")}
          placeholder={"203.0.113.4\n2001:db8::/32"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={callerIp === UNKNOWN_IP ? undefined : "ips-hint"}
          className={cn(textareaClass, "mt-1.5 font-mono text-xs")}
        />
        {callerIp === UNKNOWN_IP ? null : (
          <p id="ips-hint" className="mt-1 text-xs text-muted-foreground">
            You are on <span className="break-all font-mono text-foreground">{callerIp}</span>.
          </p>
        )}
      </div>

      {knownIps.length > 0 ? (
        <details>
          <summary className="admin-disclosure min-h-11 w-fit pr-2 text-sm">Add from recent sign-ins ({knownIps.length})</summary>
          <ul className={cn(insetListClass, "mt-2")}>
            {knownIps.map((known) => (
              <li key={known.ip}>
                <button
                  type="button"
                  onClick={() => addIp(known.ip)}
                  aria-label={`Add ${known.ip}, last used by ${known.userEmail}`}
                  className="flex min-h-11 w-full flex-col justify-center gap-x-4 gap-y-0.5 px-4 py-2 text-left text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-muted s640:flex-row s640:items-center s640:justify-between"
                >
                  <span className="break-all font-mono font-medium">{known.ip}</span>
                  <span className="min-w-0 break-words text-muted-foreground s640:text-right">
                    {known.userEmail}, {formatDateTime(known.lastSeenAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <Field label="Note (optional)" name="description" defaultValue={value.description} />

      <SaveBar>Save IP allowlist</SaveBar>
    </ActionForm>
  );
}

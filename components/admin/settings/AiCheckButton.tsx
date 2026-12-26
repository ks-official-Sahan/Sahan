"use client";

import { useState, useTransition } from "react";

import Icon from "@/components/icons/Icon";
import { checkAiProviderAction, type AiCheckState } from "@/lib/actions/integrations";
import { buttonVariants } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

// Manual AI reachability check for one Integration health row. Sends one
// short prompt (a few tokens) only when pressed; the result shows under the
// row in a live region, so a screen reader hears it without moving focus.

export default function AiCheckButton({ id, name }: { id: string; name: string }) {
  const [result, setResult] = useState<AiCheckState | null>(null);
  const [pending, startTransition] = useTransition();

  const run = () =>
    startTransition(async () => {
      try {
        let next = await checkAiProviderAction(id);
        // A paid check asks first; the server refuses it again unless the confirmation is sent.
        if (next.needsConfirmation && (await confirmAction(next.message, "Run the check"))) next = await checkAiProviderAction(id, true);
        setResult(next.needsConfirmation ? null : next);
      } catch {
        setResult({ ok: false, reachable: false, message: "The check could not run. Try again." });
      }
    });

  return (
    <>
      <button type="button" className={buttonVariants.small} onClick={run} disabled={pending} aria-label={`Check ${name} now`}>
        {pending ? <Icon lucideIconName="Loader2" className="size-3.5 animate-spin motion-reduce:animate-none" /> : null}
        {pending ? "Checking…" : "Check"}
      </button>
      <p
        role="status"
        className={cn(
          result
            ? "order-last col-span-full flex basis-full items-start gap-1.5 text-xs " +
                (result.reachable ? "text-success" : "text-destructive")
            : "sr-only"
        )}
      >
        {result ? (
          <>
            <Icon lucideIconName={result.reachable ? "CheckCircle2" : "XCircle"} className="mt-px size-3.5" />
            <span>{result.message}</span>
          </>
        ) : null}
      </p>
    </>
  );
}

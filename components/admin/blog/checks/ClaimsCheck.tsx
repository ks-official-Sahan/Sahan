"use client";

import { useQuery } from "@tanstack/react-query";

import { buttonVariants } from "@/components/admin/ui/styles";
import type { ClaimsCheckResult } from "@/lib/blog/checks/claims";

import FindingRow from "./FindingRow";
import type { CheckTarget } from "./PublishCheck";

async function fetchClaims(target: CheckTarget): Promise<ClaimsCheckResult> {
  const response = await fetch("/api/admin/ai/claims", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(target),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as (ClaimsCheckResult & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? "");
  return body;
}

/** The part of the check that uses AI. It runs only from its button, and its failure leaves the other findings alone. */
export default function ClaimsCheck({ target, onGo }: { target: CheckTarget; onGo?: () => void }) {
  const { data, dataUpdatedAt, error, isFetching, refetch } = useQuery({
    queryKey: ["admin", "blog", "claims", target],
    // No abort signal, and the answer is kept: "Show in editor" closes the sheet, and reopening must not cost a second request.
    queryFn: () => fetchClaims(target),
    // Each run costs an AI request: never on its own, and never twice for one press.
    enabled: false,
    gcTime: 30 * 60_000,
    retry: false,
    networkMode: "always",
  });
  const result = isFetching || error ? null : data;
  const status = isFetching
    ? "Looking for claims without a source… You can publish without waiting."
    : error
      ? `The claims check did not run. ${error.message} You can still publish.`.replace("  ", " ")
      : !result
        ? ""
        : result.findings.length === 0
          ? "The AI found no claim without a source. This is a hint, not proof."
          : `${result.findings.length} ${result.findings.length === 1 ? "claim" : "claims"} without a source. This is a hint, not proof: the AI can be wrong.`;

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <p className="text-sm text-muted-foreground">
        AI can look for claims that no Post source, pasted text or link supports. It gives a hint, not proof. The post, its public Post sources and the text
        pasted for it are sent to the AI Provider.
      </p>
      <button type="button" className={buttonVariants.small} aria-disabled={isFetching} onClick={() => !isFetching && void refetch()}>
        {result || error ? "Check claims again" : "Check claims with AI"}
      </button>
      <p role="status" className="text-sm text-muted-foreground">
        {status}
      </p>
      {result ? (
        <p className="text-sm text-muted-foreground">
          Checked at {new Date(dataUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Later changes are not in this answer.
        </p>
      ) : null}
      {result?.notes.map((note) => (
        <p key={note} className="text-sm text-muted-foreground">
          {note}
        </p>
      ))}
      {result?.findings.length ? (
        <ul className="divide-y divide-border">
          {result.findings.map((finding) => (
            <FindingRow key={finding.place.text} finding={finding} onGo={onGo} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

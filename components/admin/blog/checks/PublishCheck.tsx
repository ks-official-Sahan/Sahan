"use client";

import { useQuery } from "@tanstack/react-query";

import type { CheckFinding, CheckResult } from "@sahan-sac/blog-kit/checks";

import { badgeClass, badgeWarningClass, buttonVariants, linkClass } from "@/components/admin/ui/styles";
import type { PostFields } from "@/lib/blog/checks/extract";

import { goToPlace } from "./go-to-place";

/** A saved post is checked as saved, because that is what gets published. */
export type CheckTarget = { postId: string } | { fields: PostFields };

async function fetchCheck(target: CheckTarget, signal: AbortSignal): Promise<CheckResult> {
  const response = await fetch("/api/admin/blog/check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(target),
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(`Check failed (${response.status})`);
  return (await response.json()) as CheckResult;
}

function Finding({ finding, onGo }: { finding: CheckFinding; onGo?: () => void }) {
  const unknown = finding.kind === "unchecked-link";
  return (
    <li className="space-y-1.5 py-3">
      <span className={unknown ? badgeClass : badgeWarningClass}>{unknown ? "Could not check" : "Warning"}</span>
      <p className="break-words text-sm">{finding.message}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={buttonVariants.small}
          onClick={() => {
            onGo?.();
            // After the sheet has closed and given its focus back.
            setTimeout(() => goToPlace(finding.place), 50);
          }}
        >
          Show in editor
        </button>
        {finding.relatedUrl ? (
          <a href={finding.relatedUrl} target="_blank" rel="noopener" className={`${linkClass} inline-flex min-h-6 items-center text-sm`}>
            Open the earlier post
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** Runs the check when it appears and lists what it found. It only informs: Publish and Schedule never wait for it. */
export default function PublishCheck({ target, onGo }: { target: CheckTarget; onGo?: () => void }) {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "blog", "check", target],
    queryFn: ({ signal }) => fetchCheck(target, signal),
    // One run per opening, never a silent repeat: each one fetches the post's links.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Offline must fail at once and say so, not wait.
    networkMode: "always",
  });
  // A failed "Check again" must not leave the earlier answer standing.
  const findings = isError ? [] : (data?.findings ?? []);
  const summary = isFetching
    ? "Checking the post… You can publish without waiting."
    : isError || !data
      ? "The check did not run. You can still publish."
      : findings.length === 0
        ? "Nothing found."
        : `${findings.length} ${findings.length === 1 ? "thing" : "things"} to look at. You can still publish.`;

  return (
    <section aria-label="Check before publishing" className="space-y-2">
      <p role="status" className="text-sm text-muted-foreground">
        {summary}
      </p>
      {!isFetching && findings.length > 0 ? (
        <ul className="divide-y divide-border">
          {findings.map((finding, index) => (
            <Finding key={index} finding={finding} onGo={onGo} />
          ))}
        </ul>
      ) : null}
      {isFetching ? null : (
        <button type="button" className={buttonVariants.small} onClick={() => void refetch()}>
          Check again
        </button>
      )}
    </section>
  );
}

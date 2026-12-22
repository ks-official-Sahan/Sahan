"use client";

import { useQuery } from "@tanstack/react-query";

import type { CheckResult } from "@sahan-sac/blog-kit/checks";

import { buttonVariants } from "@/components/admin/ui/styles";
import type { PostFields } from "@/lib/blog/checks/extract";

import ClaimsCheck from "./ClaimsCheck";
import FindingRow from "./FindingRow";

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

/** Runs the check when it appears and lists what it found. It only informs: Publish and Schedule never wait for it. */
export default function PublishCheck({ target, canUseAi, onGo }: { target: CheckTarget; canUseAi: boolean; onGo?: () => void }) {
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
            <FindingRow key={index} finding={finding} onGo={onGo} />
          ))}
        </ul>
      ) : null}
      {isFetching ? null : (
        <button type="button" className={buttonVariants.small} onClick={() => void refetch()}>
          Check again
        </button>
      )}
      {canUseAi ? <ClaimsCheck target={target} onGo={onGo} /> : null}
    </section>
  );
}

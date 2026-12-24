"use client";

import type { CheckFinding } from "@sahan-sac/blog-kit/checks";

import { badgeClass, badgeWarningClass, buttonVariants, linkClass } from "@/components/admin/ui/styles";

import { goToPlace } from "./go-to-place";

/** One warning of a check, with the button that leads to its place in the editor. */
export default function FindingRow({ finding, onGo }: { finding: CheckFinding; onGo?: () => void }) {
  const label = finding.kind === "unchecked-link" || finding.kind === "unchecked-source" ? "Could not check" : finding.kind === "unsupported-claim" ? "AI hint" : null;
  return (
    <li className="space-y-1.5 py-3">
      <span className={label ? badgeClass : badgeWarningClass}>{label ?? "Warning"}</span>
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

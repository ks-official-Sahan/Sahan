import { badgeClass, badgeSuccessClass, badgeWarningClass } from "@/components/admin/ui/styles";
import type { MoveCount, MoveItemState, MoveState } from "@/lib/data/media-moves";

// The words and sums of the Moves pages.

export const STATE_LABEL: Record<MoveState, string> = { running: "Running", paused: "Paused", finished: "Finished" };
export const STATE_BADGE: Record<MoveState, string> = { running: badgeClass, paused: badgeWarningClass, finished: badgeSuccessClass };

export interface MoveTotals {
  files: number;
  bytes: number;
  /** On the new account, also when the old copy is deleted already. */
  moved: number;
  failed: number;
  undone: number;
  left: number;
}

export function totalsOf(counts: readonly MoveCount[]): MoveTotals {
  const files = (...states: MoveItemState[]) => counts.reduce((sum, count) => (states.includes(count.state) ? sum + count.files : sum), 0);
  return {
    files: counts.reduce((sum, count) => sum + count.files, 0),
    bytes: counts.reduce((sum, count) => sum + count.bytes, 0),
    moved: files("switched", "done"),
    failed: files("failed"),
    undone: files("undone"),
    left: files("waiting", "copied"),
  };
}

export const filesText = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "file" : "files"}`;

export function progressText({ files, moved, failed, undone, left }: MoveTotals): string {
  return [`${moved.toLocaleString("en-US")} of ${filesText(files)} moved`, left ? `${left.toLocaleString("en-US")} waiting` : "", failed ? `${failed} failed` : "", undone ? `${undone} undone` : ""].filter(Boolean).join(", ");
}

const REFUSED: Record<string, string> = {
  not_allowed: "You cannot move files between accounts.",
  invalid: "That was not understood. Reload the page and try again.",
  step_up_cancelled: "Not unlocked, so nothing was changed.",
  session_ended: "Your session has ended. Sign in again.",
  nothing_to_move: "There is nothing to move: the files are there already, or another move has them.",
  changed: "This has changed since the page was loaded. Reload it.",
  not_found: "This file can no longer be put back. Reload the page.",
  copy_missing: "The old copy is gone or has changed, so the file stays where it is.",
};

export function moveRefusal(result: { error?: string; reason?: string }): string {
  return result.reason ?? REFUSED[result.error ?? ""] ?? "Something went wrong. Reload the page to see whether anything changed.";
}

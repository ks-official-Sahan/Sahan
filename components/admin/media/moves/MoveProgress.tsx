"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { StepUpRun } from "@/components/admin/ai/run-with-step-up";
import { useStepUp } from "@/components/admin/ai/use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";
import Notice from "@/components/admin/ui/Notice";
import ProgressBar from "@/components/admin/ui/ProgressBar";
import { buttonVariants, cardClass, insetListClass } from "@/components/admin/ui/styles";
import { mediaMoveProgressAction, steerMediaMoveAction, undoMediaMoveItemAction } from "@/lib/actions/media-moves";
import type { MoveCount, MoveState } from "@/lib/data/media-moves";
import type { SteerCommand } from "@/lib/media/move/plan";
import { cn } from "@/lib/utils";

import { sizeText } from "../accounts/account-copy";
import type { StepUpState } from "./MoveChosen";
import { moveRefusal, progressText, totalsOf } from "./move-copy";

const POLL_MS = 5_000;

export interface MoveView {
  id: string;
  state: MoveState;
  note: string | null;
  counts: MoveCount[];
  resting: boolean;
}

export interface MoveFile {
  id: string;
  label: string;
  error: string | null;
  /** When the old copy is deleted, as text. */
  until: string | null;
}

const DONE: Record<SteerCommand, string> = {
  pause: "Paused. A file that is being copied is finished first.",
  resume: "Running again.",
  retry: "The failed files are tried again.",
  cancel: "Cancelled. Files that moved already stay on the new account.",
};

export default function MoveProgress({ move, failed, moved, shown, stepUp }: { move: MoveView; failed: MoveFile[]; moved: MoveFile[]; /** The most rows a list has. */ shown: number; stepUp: StepUpState }) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const totals = totalsOf(move.counts);
  const current = JSON.stringify([move.state, move.note, move.counts, move.resting]);
  // A cancelled move still finishes the file that is being copied.
  const working = move.state === "running" || (move.state === "finished" && totals.left > 0);

  // The server page holds the figures; this only asks whether they changed. A hidden tab asks nothing.
  useEffect(() => {
    if (!working) return;
    let asking = false;
    const timer = window.setInterval(async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const now = await mediaMoveProgressAction({ id: move.id });
        if (now.ok && JSON.stringify([now.state, now.note, now.counts, now.resting]) !== current) router.refresh();
      } catch {
        // The next turn asks again.
      } finally {
        asking = false;
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [working, move.id, current, router]);

  async function act(action: () => Promise<StepUpRun & { reason?: string }>, done: string) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await step.run(action);
      setMessage(result.ok ? { text: done, bad: false } : { text: moveRefusal(result), bad: true });
      router.refresh();
    } catch {
      setMessage({ text: moveRefusal({}), bad: true });
    } finally {
      setBusy(false);
    }
  }

  const steer = (command: SteerCommand) => act(() => steerMediaMoveAction({ id: move.id, command }), DONE[command]);

  async function cancel() {
    if (await confirmAction("Cancel this move? Files that have not moved stay where they are. Files that moved already stay on the new account.", "Cancel move", true)) await steer("cancel");
  }

  async function undo(file: MoveFile) {
    if (await confirmAction(`Put "${file.label}" back? Every page that uses it gets the old address again.`, "Put back")) await act(() => undoMediaMoveItemAction({ id: file.id }), `${file.label} is back on its old account.`);
  }

  const button = (label: string, onClick: () => void, look: string = buttonVariants.small) => (
    <button type="button" className={cn(look, busy && "opacity-60")} aria-disabled={busy || undefined} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="move-progress" className={cn(cardClass, "space-y-4 p-4 s640:p-6")}>
        <h2 id="move-progress" className="text-base font-semibold">
          Progress
        </h2>
        <div className="space-y-2">
          <p role="status" className="text-sm font-medium tabular-nums">
            {progressText(totals)}
          </p>
          <ProgressBar done={totals.files - totals.left} total={totals.files} />
          <p className="text-sm text-muted-foreground tabular-nums">{sizeText(totals.bytes)} in all</p>
        </div>
        {move.note ? (
          <Notice tone="warning">
            <p>{move.note}</p>
          </Notice>
        ) : null}
        {move.resting && working ? <p className="text-sm">The database is resting, so the move waits. It goes on by itself.</p> : null}
        {working && !move.resting ? <p className="text-sm text-muted-foreground">You can close this page. The move goes on.</p> : null}
        <div className="flex flex-wrap gap-2">
          {move.state === "running" ? button("Pause", () => void steer("pause")) : null}
          {move.state === "paused" ? button("Resume", () => void steer("resume")) : null}
          {totals.failed > 0 ? button("Try failed files again", () => void steer("retry")) : null}
          {move.state !== "finished" ? button("Cancel move", () => void cancel(), buttonVariants.smallDanger) : null}
        </div>
        {message ? (
          message.bad ? (
            <Notice tone="danger" alert>
              <p>{message.text}</p>
            </Notice>
          ) : (
            <p role="status" className="text-sm font-medium">
              {message.text}
            </p>
          )
        ) : null}
      </section>

      {failed.length > 0 ? (
        <section aria-labelledby="move-failed" className="space-y-3">
          <h2 id="move-failed" className="text-base font-semibold">
            Failed files
          </h2>
          <p className="text-sm text-muted-foreground">They are where they were.{failed.length === shown ? ` The first ${shown} are listed.` : ""}</p>
          <ul className={cn(insetListClass, "bg-card")}>
            {failed.map((file) => (
              <li key={file.id} className="space-y-1 px-4 py-3 text-sm">
                <p className="font-medium [overflow-wrap:anywhere]">{file.label}</p>
                <p className="text-muted-foreground [overflow-wrap:anywhere]">{file.error ?? "No reason was recorded."}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {moved.length > 0 ? (
        <section aria-labelledby="move-undo" className="space-y-3">
          <h2 id="move-undo" className="text-base font-semibold">
            Can be put back
          </h2>
          <p className="text-sm text-muted-foreground">The old copy of these files still exists.{moved.length === shown ? ` The first ${shown} are listed.` : ""}</p>
          <ul className={cn(insetListClass, "bg-card")}>
            {moved.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium [overflow-wrap:anywhere]">{file.label}</p>
                  {file.until ? <p className="text-muted-foreground">Until {file.until}</p> : null}
                </div>
                <button type="button" className={cn(buttonVariants.small, busy && "opacity-60")} aria-disabled={busy || undefined} aria-label={`Put back ${file.label}`} onClick={() => void undo(file)}>
                  Put back
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {step.dialog}
    </div>
  );
}

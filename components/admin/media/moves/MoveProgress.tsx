"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { StepUpRun } from "@/components/admin/ai/run-with-step-up";
import { useStepUp } from "@/components/admin/ai/use-step-up";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";
import Notice from "@/components/admin/ui/Notice";
import ProgressBar from "@/components/admin/ui/ProgressBar";
import { toast } from "@/lib/admin/toast";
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
  /** A file is being worked on, also just after a pause. */
  inFlight: boolean;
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

export default function MoveProgress({ move, failed, moved, stepUp }: { move: MoveView; failed: MoveFile[]; moved: MoveFile[]; stepUp: StepUpState }) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const progress = useRef<HTMLHeadingElement>(null);
  const undoable = useRef<HTMLHeadingElement>(null);
  const totals = totalsOf(move.counts);
  const current = JSON.stringify([move.state, move.note, move.counts, move.resting, move.inFlight]);
  // A paused or cancelled move still finishes the file that is being copied.
  const working = move.state === "running" || move.inFlight || (move.state === "finished" && totals.left > 0);

  // The server page holds the figures; this only asks whether they changed. A hidden tab asks nothing.
  useEffect(() => {
    if (!working) return;
    let asking = false;
    const timer = window.setInterval(async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const now = await mediaMoveProgressAction({ id: move.id });
        if (now.ok && JSON.stringify([now.state, now.note, now.counts, now.resting, now.inFlight]) !== current) router.refresh();
      } catch {
        // The next turn asks again.
      } finally {
        asking = false;
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [working, move.id, current, router]);

  async function act(action: () => Promise<StepUpRun & { reason?: string }>, done: string, focus: HTMLElement | null) {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await step.run(action);
      if (result.ok) {
        toast.success(done);
        // The pressed button goes away with the refresh.
        focus?.focus({ preventScroll: true });
      } else setRefusal(moveRefusal(result));
      router.refresh();
    } catch {
      setRefusal(moveRefusal({}));
    } finally {
      setBusy(false);
    }
  }

  const steer = (command: SteerCommand) => act(() => steerMediaMoveAction({ id: move.id, command }), DONE[command], progress.current);

  async function cancel() {
    if (await confirmAction("Cancel this move? Files that have not moved stay where they are. Files that moved already stay on the new account.", "Cancel move", true)) await steer("cancel");
  }

  async function undo(file: MoveFile) {
    if (await confirmAction(`Put "${file.label}" back? Every page that uses it gets the old address again.`, "Put back")) await act(() => undoMediaMoveItemAction({ id: file.id }), `${file.label} is back on its old account.`, moved.length > 1 ? undoable.current : progress.current);
  }

  const button = (label: string, onClick: () => void, look: string = buttonVariants.small) => (
    <button type="button" className={cn(look, busy && "opacity-60")} aria-disabled={busy || undefined} onClick={() => busy || onClick()}>
      {label}
    </button>
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="move-progress" className={cn(cardClass, "space-y-4 p-4 s640:p-6")}>
        <h2 id="move-progress" ref={progress} tabIndex={-1} className="text-base font-semibold outline-none">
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
        {move.resting && move.state === "running" ? <p className="text-sm">The database is resting, so the move waits. It goes on by itself.</p> : null}
        {move.state === "running" && !move.resting ? <p className="text-sm text-muted-foreground">You can close this page. The move goes on.</p> : null}
        <div className="flex flex-wrap gap-2">
          {move.state === "running" ? button("Pause", () => void steer("pause")) : null}
          {move.state === "paused" ? button("Resume", () => void steer("resume")) : null}
          {totals.failed > 0 ? button("Try failed files again", () => void steer("retry")) : null}
          {move.state !== "finished" ? button("Cancel move", () => void cancel(), buttonVariants.smallDanger) : null}
        </div>
        {refusal ? (
          <Notice tone="danger" alert>
            <p>{refusal}</p>
          </Notice>
        ) : null}
      </section>

      {failed.length > 0 ? (
        <section aria-labelledby="move-failed" className="space-y-3">
          <h2 id="move-failed" className="text-base font-semibold">
            Failed files
          </h2>
          <p className="text-sm text-muted-foreground">They are where they were.</p>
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
          <h2 id="move-undo" ref={undoable} tabIndex={-1} className="text-base font-semibold outline-none">
            Can be put back
          </h2>
          <p className="text-sm text-muted-foreground">The old copy of these files still exists.</p>
          <ul className={cn(insetListClass, "bg-card")}>
            {moved.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium [overflow-wrap:anywhere]">{file.label}</p>
                  {file.until ? <p className="text-muted-foreground">Until {file.until}</p> : null}
                </div>
                <button type="button" className={cn(buttonVariants.small, busy && "opacity-60")} aria-disabled={busy || undefined} aria-label={`Put back ${file.label}`} onClick={() => busy || void undo(file)}>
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

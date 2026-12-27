"use client";

import { useState } from "react";

import { useStepUp } from "@/components/admin/ai/use-step-up";
import { buttonVariants } from "@/components/admin/ui/styles";
import type { AccountOption } from "@/lib/media/account-options";

import { filesText } from "./move-copy";
import MovePanel from "./MovePanel";

/** As many as one start takes (lib/actions/media-moves.ts). */
export const MAX_CHOSEN = 200;

export interface StepUpState {
  factors: { totp: boolean; passkey: boolean };
  secondsLeft: number;
}

/** The Library's bar while files are being selected. */
export default function MoveChosen({ chosen, accounts, stepUp, onDone }: { chosen: string[]; accounts: AccountOption[]; stepUp: StepUpState; onDone: () => void }) {
  const step = useStepUp(stepUp);
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-2 text-sm font-medium tabular-nums">
          {filesText(chosen.length)} selected{chosen.length >= MAX_CHOSEN ? ", the most for one move" : ""}
        </p>
        <button type="button" className={buttonVariants.small} disabled={chosen.length === 0 || open} onClick={() => setOpen(true)}>
          Move to account
        </button>
        <button type="button" className={buttonVariants.small} onClick={onDone}>
          Stop selecting
        </button>
      </div>
      {open && chosen.length > 0 ? <MovePanel key={chosen.join()} title={`Move ${filesText(chosen.length)}`} selection={{ mediaIds: chosen }} targets={accounts} run={step.run} onClose={() => setOpen(false)} /> : null}
      {step.dialog}
    </div>
  );
}

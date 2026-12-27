"use client";

import { useState } from "react";

import { useStepUp } from "@/components/admin/ai/use-step-up";
import { buttonVariants } from "@/components/admin/ui/styles";
import { MAX_CHOSEN } from "@/lib/data/media-moves";
import type { AccountOption } from "@/lib/media/account-options";
import { cn } from "@/lib/utils";

import { filesText } from "./move-copy";
import MovePanel from "./MovePanel";

export interface StepUpState {
  factors: { totp: boolean; passkey: boolean };
  secondsLeft: number;
}

/** The Library's bar while files are being selected. */
export default function MoveChosen({ chosen, accounts, stepUp }: { chosen: string[]; accounts: AccountOption[]; stepUp: StepUpState }) {
  const step = useStepUp(stepUp);
  const [open, setOpen] = useState(false);
  // Closed for good: the next tick must not open it again and take the focus.
  if (open && chosen.length === 0) setOpen(false);
  const off = chosen.length === 0 || open;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-2 text-sm font-medium tabular-nums">
          {filesText(chosen.length)} selected{chosen.length >= MAX_CHOSEN ? ", the most for one move" : ""}
        </p>
        <button type="button" className={cn(buttonVariants.small, off && "opacity-60")} aria-disabled={off || undefined} onClick={() => off || setOpen(true)}>
          Move to account
        </button>
      </div>
      {open ? <MovePanel title={`Move ${filesText(chosen.length)}`} selection={{ mediaIds: chosen }} targets={accounts} run={step.run} onClose={() => setOpen(false)} /> : null}
      {step.dialog}
    </div>
  );
}

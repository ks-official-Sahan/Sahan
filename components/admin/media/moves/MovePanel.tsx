"use client";

import { Select } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { StepUpRun } from "@/components/admin/ai/run-with-step-up";
import { sizeText } from "@/components/admin/media/accounts/account-copy";
import Notice from "@/components/admin/ui/Notice";
import { buttonVariants, cardClass } from "@/components/admin/ui/styles";
import { planMediaMoveAction, startMediaMoveAction } from "@/lib/actions/media-moves";
import type { AccountOption } from "@/lib/media/account-options";
import type { MovePlan, MoveSelection } from "@/lib/media/move/plan";
import { cn } from "@/lib/utils";

import { filesText, moveRefusal } from "./move-copy";

export interface MovePanelProps {
  title: string;
  selection: MoveSelection;
  /** Where the files may go. */
  targets: AccountOption[];
  /** For an account that is emptied: what happens to it at the start. */
  note?: string;
  /** useStepUp().run */
  run: <T extends StepUpRun>(action: () => Promise<T>) => Promise<T | { ok: false; error: "step_up_cancelled" }>;
  onClose: () => void;
}

/** Choose the account, see what the move would do, then start it. A new selection needs a new `key`. */
export default function MovePanel({ title, selection, targets, note, run, onClose }: MovePanelProps) {
  const router = useRouter();
  const [to, setTo] = useState<string | null>(null);
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // Only the answer for the last chosen account counts.
  const asked = useRef(0);

  async function choose(id: string | null) {
    const turn = ++asked.current;
    setTo(id);
    setPlan(null);
    setError(null);
    if (!id) return;
    try {
      const result = await planMediaMoveAction({ selection, toAccountId: id });
      if (turn !== asked.current) return;
      if ("plan" in result) setPlan(result.plan);
      else setError(moveRefusal(result));
    } catch {
      if (turn === asked.current) setError(moveRefusal({}));
    }
  }

  async function start() {
    if (!to || starting) return;
    setStarting(true);
    setError(null);
    try {
      const result = await run(() => startMediaMoveAction({ selection, toAccountId: to }));
      if (result.ok && "id" in result) return router.push(`/admin/media/moves/${result.id}`);
      setError(moveRefusal(result));
    } catch {
      setError(moveRefusal({}));
    }
    setStarting(false);
  }

  const ready = plan !== null && plan.files > 0 && !plan.refused;

  return (
    <section aria-label={title} className={cn(cardClass, "space-y-4 p-4 s640:p-6")}>
      <h2 className="text-base font-semibold">{title}</h2>
      <Select label="Move to" placeholder="Choose an account" value={to} onChange={(id) => void choose(id)} data={targets.map(({ id, name }) => ({ value: id, label: name }))} allowDeselect={false} disabled={starting} className="max-w-sm" />
      <div role="status" className="space-y-2 text-sm">
        {to && !plan && !error ? <p className="text-muted-foreground">Counting the files…</p> : null}
        {plan ? (
          <>
            <p className="font-medium">
              {plan.files === 0 ? "No file would move." : `${filesText(plan.files)}, ${sizeText(plan.bytes)}, would move.`}
              {plan.files > 0 && !plan.refused ? " They fit on the account." : ""}
            </p>
            {plan.refused ? <p className="text-destructive">{plan.refused}</p> : null}
            {plan.unsized > 0 ? <p>The size of {filesText(plan.unsized)} is not known and not counted.</p> : null}
            {plan.alreadyThere > 0 ? <p>{filesText(plan.alreadyThere)} already there.</p> : null}
            {plan.siteFiles > 0 ? <p>{plan.siteFiles === 1 ? "1 site file stays" : `${plan.siteFiles} site files stay`} where they are: the site&apos;s code points to their addresses.</p> : null}
          </>
        ) : null}
      </div>
      {plan && plan.notResized > 0 ? (
        <Notice tone="warning">
          <p>{plan.notResized === 1 ? "1 image leaves" : `${plan.notResized} images leave`} Cloudinary for a bucket. Buckets do not resize images, so visitors download the full size.</p>
        </Notice>
      ) : null}
      {note ? <p className="text-sm">{note}</p> : null}
      <p className="text-sm text-muted-foreground">Each file is copied and checked first. Then every page that uses it gets the new address. The old copy stays for 7 days, so a move can be undone.</p>
      {error ? (
        <Notice tone="danger" alert>
          <p>{error}</p>
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonVariants.primary} disabled={!ready || starting} onClick={() => void start()}>
          {starting ? "Starting…" : "Start moving"}
        </button>
        <button type="button" className={buttonVariants.secondary} disabled={starting} onClick={onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}

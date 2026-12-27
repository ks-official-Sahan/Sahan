"use client";

import { Select } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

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

/** Waits for the last of several quick ticks. */
const PLAN_DELAY_MS = 250;

/** Choose the account, see what the move would do, then start it. Takes the focus, and gives it back on Cancel. */
export default function MovePanel({ title, selection, targets, note, run, onClose }: MovePanelProps) {
  const router = useRouter();
  const [to, setTo] = useState<string | null>(null);
  // An answer counts only for the files and the account it was asked for.
  const [answer, setAnswer] = useState<{ asked: string; plan?: MovePlan; error?: string } | null>(null);
  // Kept apart from the plan: a selection that changes and changes back must still show it.
  const [failure, setFailure] = useState<{ asked: string; error: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [leaving, startLeaving] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  const starting = sending || leaving;
  const asked = JSON.stringify({ selection, toAccountId: to });
  const { plan = null, error: planError = null } = answer?.asked === asked ? answer : {};
  const error = failure?.asked === asked ? failure.error : planError;

  useEffect(() => {
    opener.current ??= document.activeElement;
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const input = JSON.parse(asked) as { toAccountId: string | null };
    if (!input.toAccountId) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      const result = await planMediaMoveAction(input).catch(() => ({}));
      if (current) setAnswer("plan" in result ? { asked, plan: result.plan } : { asked, error: moveRefusal(result) });
    }, PLAN_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [asked]);

  const ready = plan !== null && plan.files > 0 && !plan.refused;

  async function start() {
    if (!to || !ready || starting) return;
    setSending(true);
    setFailure(null);
    const result = await run(() => startMediaMoveAction({ selection, toAccountId: to })).catch(() => ({ ok: false as const, error: "unexpected" }));
    if (result.ok && "id" in result) startLeaving(() => router.push(`/admin/media/moves/${result.id}`));
    else setFailure({ asked, error: moveRefusal(result) });
    setSending(false);
  }

  function close() {
    if (starting) return;
    onClose();
    if (opener.current instanceof HTMLElement) opener.current.focus();
  }

  return (
    <section aria-label={title} className={cn(cardClass, "space-y-4 p-4 s640:p-6")}>
      <h2 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
        {title}
      </h2>
      <Select label="Move to" placeholder="Choose an account" value={to} onChange={setTo} data={targets.map(({ id, name }) => ({ value: id, label: name }))} allowDeselect={false} disabled={starting} className="max-w-sm" />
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
        <button type="button" className={cn(buttonVariants.primary, (!ready || starting) && "opacity-60")} aria-disabled={!ready || starting || undefined} onClick={() => void start()}>
          {starting ? "Starting…" : "Start moving"}
        </button>
        <button type="button" className={cn(buttonVariants.secondary, starting && "opacity-60")} aria-disabled={starting || undefined} onClick={close}>
          Cancel
        </button>
      </div>
    </section>
  );
}

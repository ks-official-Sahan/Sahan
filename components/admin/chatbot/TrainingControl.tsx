"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import { badgeSuccessClass, badgeWarningClass, buttonVariants, fieldClass } from "@/components/admin/ui/styles";
import { idleState, type ActionState } from "@/lib/actions/state";
import { setTrainingSourcesAction } from "@/lib/actions/training-sources";
import { toast } from "@/lib/admin/toast";
import { parseTrainingFilter, TRAINING_FILTER_LABEL, TRAINING_FILTERS, type ChoosableKind, type TrainingFilter, type TrainingStatus } from "@/lib/chatbot/knowledge/tags";
import { cn } from "@/lib/utils";

export function TrainingBadge({ status }: { status: TrainingStatus | undefined }) {
  if (!status) return null;
  return <span className={status === "used" ? badgeSuccessClass : badgeWarningClass}>{TRAINING_FILTER_LABEL[status]}</span>;
}

/**
 * The tag of one original and, for people who manage training, the button that
 * adds or removes it. A plain button, not a form, because two of the lists are
 * one big form already.
 */
export function TrainingControl({
  kind,
  refId,
  name,
  status,
  canManage,
  canAdd,
  showTag = true,
  onDone,
  className,
}: {
  kind: ChoosableKind;
  refId: string;
  /** For screen readers: which item the button acts on. */
  name: string;
  status: TrainingStatus | undefined;
  canManage: boolean;
  /** Public now. The server checks it again. */
  canAdd: boolean;
  /** Off where every row is in the Knowledge anyway. */
  showTag?: boolean;
  onDone?: () => void;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const showButton = canManage && (status !== undefined || canAdd);
  if (!status && !showButton) return null;

  const change = () => {
    if (pending) return;
    const formData = new FormData();
    formData.set("kind", kind);
    formData.set("id", refId);
    formData.set("included", status ? "false" : "true");
    startTransition(async () => {
      let result: ActionState;
      try {
        result = await setTrainingSourcesAction(idleState, formData);
      } catch {
        toast.error("Could not reach the server. Try again.");
        return;
      }
      if (result.ok) toast.success(result.message ?? "Saved.");
      else toast.error(result.error ?? "Could not change the Training sources. Try again.");
      if (result.ok) onDone?.();
    });
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {showTag ? <TrainingBadge status={status} /> : null}
      {showButton ? (
        <button type="button" onClick={change} aria-disabled={pending} aria-busy={pending} className={cn(buttonVariants.small, pending && "opacity-60")}>
          {status ? "Remove from training" : "Add to training"}
          <span className="sr-only">: {name}</span>
        </button>
      ) : null}
    </div>
  );
}

/** Add and remove for the rows ticked in a list that already has bulk actions. */
export function TrainingBulkActions({ kind, idsJson, onResult }: { kind: ChoosableKind; idsJson: string; onResult: (state: ActionState) => void }) {
  return (
    <ActionForm action={setTrainingSourcesAction} onResult={onResult} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="ids" value={idsJson} />
      <SubmitButton name="included" value="true" variant="small" pendingLabel="Working…">
        Add to training
      </SubmitButton>
      <SubmitButton name="included" value="false" variant="small" pendingLabel="Working…">
        Remove from training
      </SubmitButton>
    </ActionForm>
  );
}

/** Sets `?training=` and returns to the first page, unless the list keeps its own state (`onChange`). */
export function TrainingFilterSelect({
  value,
  onChange,
  filters = TRAINING_FILTERS,
  className,
}: {
  value: TrainingFilter | undefined;
  onChange?: (value: TrainingFilter | undefined) => void;
  filters?: readonly TrainingFilter[];
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const navigate = (next: TrainingFilter | undefined) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set("training", next);
    else params.delete("training");
    params.delete("page");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };

  return (
    <select
      aria-label="Filter by training"
      value={value ?? ""}
      onChange={(event) => (onChange ?? navigate)(parseTrainingFilter(event.target.value))}
      className={cn(fieldClass, "w-auto min-w-44", className)}
    >
      <option value="">Training: any</option>
      {filters.map((filter) => (
        <option key={filter} value={filter}>
          {TRAINING_FILTER_LABEL[filter]}
        </option>
      ))}
    </select>
  );
}

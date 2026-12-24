"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";

import Icon from "@/components/icons/Icon";
import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import OtpField from "@/components/admin/ui/OtpField";
import { buttonVariants, linkClass } from "@/components/admin/ui/styles";
import { confirmRestoreAction, previewRestoreAction, requestRestoreAction, runRestoreAction, verifyBackupAction } from "@/lib/actions/backups";
import { idleState } from "@/lib/actions/state";
import { toast } from "@/lib/admin/toast";
import type { RestorePreview } from "@/lib/backup/admin-restore";
import { blockersOf, closeGroups, groupLabel, type RestoreGroupKey } from "@/lib/backup/groups";
import { cn } from "@/lib/utils";

type Step =
  | { kind: "start" }
  | { kind: "choose"; preview: RestorePreview }
  | { kind: "confirm"; preview: RestorePreview; groups: RestoreGroupKey[] }
  | { kind: "code"; preview: RestorePreview; groups: RestoreGroupKey[]; ticket: string }
  | { kind: "running"; groups: RestoreGroupKey[]; ticket: string }
  | { kind: "done"; ok: boolean; message: string };

const STAGES = ["Verify", "Choose", "Confirm", "Restore"] as const;
const stageOf = (step: Step): number =>
  step.kind === "start" ? 0 : step.kind === "choose" ? 1 : step.kind === "confirm" || step.kind === "code" ? 2 : step.kind === "running" ? 3 : 4;

const OPT_IN = new Set<RestoreGroupKey>(["apiClients", "other"]);
const OPT_IN_NOTE: Partial<Record<RestoreGroupKey, string>> = { apiClients: "Brings back keys revoked since this backup", other: "Tables without a named part" };

const count = (value: number) => value.toLocaleString("en");

/**
 * Restore (or undo a restore) in four connected steps: verify the backup
 * against the live database, choose what to replace, confirm with the
 * backup's date and an emailed code, then restore. lib/actions/backups.ts
 * checks every step again; this component only guides.
 */
export function RestorePanel({ backupId, date, email, undoGroups }: { backupId: string; date: string; email: string; undoGroups: string[] | null }) {
  const undo = undoGroups !== null;
  const [step, setStep] = useState<Step>({ kind: "start" });
  const [verifying, startVerify] = useTransition();
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const verify = () =>
    startVerify(async () => {
      setVerifyError(null);
      const result = await previewRestoreAction(backupId).catch(() => ({ ok: false as const, error: "The check could not run. Try again." }));
      if (result.ok) setStep({ kind: "choose", preview: result.preview });
      else setVerifyError(result.error);
    });

  return (
    <div className="space-y-6">
      <Stepper current={stageOf(step)} />
      {step.kind === "start" ? (
        <div className="space-y-3">
          <p className="max-w-prose text-sm text-muted-foreground">
            First, every table is downloaded and its seal, checksum and row count checked, then compared with the live data. Nothing changes yet.
          </p>
          <button type="button" onClick={verify} disabled={verifying} aria-busy={verifying} className={buttonVariants.primary}>
            <Icon lucideIconName={verifying ? "Loader2" : "Database"} className={cn("size-4", verifying && "animate-spin motion-reduce:animate-none")} />
            {verifying ? "Checking every table..." : undo ? "Verify the undo copy" : "Verify this backup"}
          </button>
          {verifyError ? (
            <p role="alert" className="text-sm text-destructive">
              {verifyError}
            </p>
          ) : null}
        </div>
      ) : null}
      {step.kind === "choose" ? (
        <ChooseGroups
          preview={step.preview}
          initial={undoGroups}
          onBack={() => setStep({ kind: "start" })}
          onNext={(groups) => setStep({ kind: "confirm", preview: step.preview, groups })}
        />
      ) : null}
      {step.kind === "confirm" ? (
        <div className="space-y-5">
          <Summary preview={step.preview} groups={step.groups} />
          <ActionForm
            action={requestRestoreAction}
            onResult={(result) => result.ok && result.challengeId && setStep({ kind: "code", preview: step.preview, groups: step.groups, ticket: result.challengeId })}
            className="space-y-4"
          >
            <input type="hidden" name="backupId" value={backupId} />
            <input type="hidden" name="groups" value={step.groups.join(",")} />
            <Field label={`Type ${date} to confirm`} name="confirmDate" hint="The backup's date. A code is then emailed to you." autoComplete="off" required className="max-w-xs" />
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton variant="primary" pendingLabel="Sending code...">
                Email me a code
              </SubmitButton>
              <button type="button" className={buttonVariants.secondary} onClick={() => setStep({ kind: "choose", preview: step.preview })}>
                Change what to restore
              </button>
            </div>
          </ActionForm>
        </div>
      ) : null}
      {step.kind === "code" ? (
        <div className="space-y-5">
          <Summary preview={step.preview} groups={step.groups} />
          <ActionForm
            action={confirmRestoreAction}
            onResult={(result) => result.ok && result.challengeId && setStep({ kind: "running", groups: step.groups, ticket: result.challengeId })}
            className="max-w-sm space-y-4"
          >
            <input type="hidden" name="challengeId" value={step.ticket} />
            <p className="text-sm text-muted-foreground">
              Enter the code sent to <span className="font-medium text-foreground">{email}</span>. A safety backup of the current data is taken first, then the
              restore runs.
            </p>
            <CodeStep />
            <button type="button" onClick={() => setStep({ kind: "confirm", preview: step.preview, groups: step.groups })} className={linkClass}>
              Cancel
            </button>
          </ActionForm>
        </div>
      ) : null}
      {step.kind === "running" ? <Running ticket={step.ticket} onDone={(ok, message) => setStep({ kind: "done", ok, message })} /> : null}
      {step.kind === "done" ? (
        <div role="status" className={cn("flex items-start gap-3 rounded-xl p-4", step.ok ? "bg-success/10" : "bg-destructive/10")}>
          <Icon lucideIconName={step.ok ? "CheckCircle2" : "AlertCircle"} className={cn("mt-0.5 size-5 shrink-0", step.ok ? "text-success" : "text-destructive")} />
          <div className="space-y-2">
            <p className="text-sm font-medium">{step.message}</p>
            {step.ok ? (
              <Link href="/admin/backups" className={linkClass}>
                See the safety backup
              </Link>
            ) : (
              <button type="button" className={linkClass} onClick={() => setStep({ kind: "start" })}>
                Start again
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Stepper({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2" aria-label="Restore steps">
      {STAGES.map((label, index) => {
        const state = index < current ? "done" : index === current ? "current" : "next";
        return (
          <li key={label} className="flex flex-1 items-center gap-2 last:flex-none" aria-current={state === "current" ? "step" : undefined}>
            <span
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-200",
                state === "done" && "bg-primary text-primary-foreground",
                state === "current" && "border-2 border-primary text-foreground",
                state === "next" && "border border-input text-muted-foreground"
              )}
            >
              {state === "done" ? <Icon name="checked" className="size-3.5" /> : index + 1}
            </span>
            <span className={cn("hidden text-sm s480:inline", state === "next" ? "text-muted-foreground" : "font-medium")}>
              {label}
              {state === "done" ? <span className="sr-only"> (done)</span> : null}
            </span>
            {index < STAGES.length - 1 ? (
              <span aria-hidden className="h-0.5 min-w-4 flex-1 overflow-hidden rounded-full bg-border">
                <span className={cn("block h-full origin-left bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none", index < current ? "scale-x-100" : "scale-x-0")} />
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function ChooseGroups({
  preview,
  initial,
  onBack,
  onNext,
}: {
  preview: RestorePreview;
  initial: string[] | null;
  onBack: () => void;
  onNext: (groups: RestoreGroupKey[]) => void;
}) {
  const offered = preview.groups.map((group) => group.key);
  // Safe default: an undo puts back what the restore replaced. A restore starts with every named part except
  // API clients (would revive keys revoked since) and unnamed tables; both stay one tick away.
  const blockers = (key: RestoreGroupKey) => blockersOf([key], preview.needs, preview.blocked);
  const usable = offered.filter((key) => blockers(key).length === 0);
  const [selected, setSelected] = useState<Set<RestoreGroupKey>>(
    () => new Set(initial?.length ? usable.filter((key) => initial.includes(key)) : usable.filter((key) => !OPT_IN.has(key)))
  );
  const effective = closeGroups(selected, preview.needs);
  // Parts pulled in that this backup has no rows for are emptied-and-refilled-with-nothing; count only real ones.
  const parts = effective.filter((key) => offered.includes(key));
  const forcedBy = (key: RestoreGroupKey) => [...selected].filter((parent) => parent !== key && closeGroups([parent], preview.needs).includes(key));
  const toggle = (key: RestoreGroupKey) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="space-y-5">
      <p className="flex items-center gap-2 text-sm font-medium text-success">
        <Icon lucideIconName="CircleCheck" className="size-4" />
        Verified: {count(preview.verified.tables)} tables, {count(preview.verified.rows)} rows, every seal and checksum intact.
      </p>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">What to restore</legend>
        <p className="mb-3 text-sm text-muted-foreground">Unticked parts keep their current data. Accounts, roles, MFA, sessions and the audit log are never restored.</p>
        <ul className="grid gap-2 s640:grid-cols-2">
          {preview.groups.map((group) => {
            const on = effective.includes(group.key);
            const forced = !selected.has(group.key) && on;
            const blockedBy = blockers(group.key);
            const backupRows = group.tables.reduce((sum, table) => sum + table.backupRows, 0);
            const liveRows = group.tables.reduce((sum, table) => sum + (table.liveRows ?? 0), 0);
            const id = `restore-group-${group.key}`;
            return (
              <li key={group.key}>
                <label
                  htmlFor={id}
                  className={cn(
                    "flex min-h-14 cursor-pointer items-start gap-3 rounded-xl bg-muted/40 p-3 transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                    on && "bg-primary/10",
                    (forced || blockedBy.length > 0) && "cursor-not-allowed",
                    blockedBy.length > 0 && "opacity-70"
                  )}
                >
                  <input
                    id={id}
                    type="checkbox"
                    checked={on}
                    disabled={forced || blockedBy.length > 0}
                    onChange={() => toggle(group.key)}
                    aria-describedby={blockedBy.length > 0 ? `${id}-blocked` : undefined}
                    className="mt-1 size-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-sm font-medium">{groupLabel(group.key)}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {count(backupRows)} rows in backup · {count(liveRows)} now
                      {on && liveRows > backupRows ? <span className="font-medium text-warning"> · {count(liveRows - backupRows)} fewer after</span> : null}
                    </span>
                    {blockedBy.length > 0 ? (
                      <span id={`${id}-blocked`} className="block text-xs font-medium text-warning">
                        Not in this backup: <span className="font-mono">{blockedBy.join(", ")}</span>. Restoring would empty {blockedBy.length === 1 ? "it" : "them"}.
                      </span>
                    ) : null}
                    {OPT_IN_NOTE[group.key] ? <span className="block text-xs font-medium text-warning">{OPT_IN_NOTE[group.key]}</span> : null}
                    {forced ? <span className="block text-xs text-muted-foreground">Comes with {forcedBy(group.key).map(groupLabel).join(", ")}</span> : null}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {preview.droppedColumns.length > 0 ? (
        <p className="max-w-prose rounded-xl bg-warning/10 p-3 text-sm">
          The live database no longer has {preview.droppedColumns.length === 1 ? "this column" : "these columns"}, so {preview.droppedColumns.length === 1 ? "its" : "their"}{" "}
          values are left out: <span className="font-mono text-xs break-all">{preview.droppedColumns.join(", ")}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={buttonVariants.primary} disabled={parts.length === 0} onClick={() => onNext(effective)}>
          Review {parts.length} {parts.length === 1 ? "part" : "parts"}
        </button>
        <button type="button" className={buttonVariants.secondary} onClick={onBack}>
          Back
        </button>
        {parts.length === 0 ? <p className="text-sm text-muted-foreground">Tick at least one part to continue.</p> : null}
      </div>
    </div>
  );
}

function Summary({ preview, groups }: { preview: RestorePreview; groups: RestoreGroupKey[] }) {
  const chosen = preview.groups.filter((group) => groups.includes(group.key));
  const kept = preview.groups.filter((group) => !groups.includes(group.key));
  return (
    <div className="grid gap-4 rounded-xl bg-muted/40 p-4 s640:grid-cols-2">
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Replaced with the backup</h3>
        <ul className="space-y-1 text-sm">
          {chosen.map((group) => (
            <li key={group.key} className="flex justify-between gap-3 tabular-nums">
              <span>{groupLabel(group.key)}</span>
              <span className="text-muted-foreground">
                {count(group.tables.reduce((sum, table) => sum + (table.liveRows ?? 0), 0))} to {count(group.tables.reduce((sum, table) => sum + table.backupRows, 0))} rows
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Kept as they are now</h3>
        <p className="text-sm text-muted-foreground">
          {[...kept.map((group) => groupLabel(group.key)), "Accounts, roles, MFA, sessions, audit log", "Maintenance and IP allowlist settings", "Chatbot privacy approval and AI uses"].join(" · ")}
        </p>
      </div>
    </div>
  );
}

function CodeStep() {
  return (
    <>
      <OtpField id="restore-code" label="6 digit code" autoFocus busy={false} />
      <SubmitButton variant="danger" pendingLabel="Taking a safety backup...">
        Restore now
      </SubmitButton>
    </>
  );
}

function Running({ ticket, onDone }: { ticket: string; onDone: (ok: boolean, message: string) => void }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const form = new FormData();
    form.set("ticket", ticket);
    runRestoreAction(idleState, form).then(
      (result) => {
        if (result.ok) toast.success(result.message ?? "Restored.");
        else toast.error(result.error ?? "The restore failed.");
        onDone(result.ok, result.ok ? (result.message ?? "Restored.") : (result.error ?? "The restore failed."));
      },
      () => onDone(false, "The restore request failed. Check the audit log and the backups list before trying again.")
    );
  }, [ticket, onDone]);
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <p className="text-sm font-medium">Restoring. The public site is in maintenance mode until this finishes. Keep this tab open.</p>
      {/* Indeterminate: the request reports only when it ends, so the bar shows work, not a fake percentage. */}
      <div aria-hidden className="h-1.5 max-w-sm overflow-hidden rounded-full bg-border">
        <div className="restore-progress h-full w-1/3 rounded-full bg-primary motion-reduce:w-full motion-reduce:animate-none" />
      </div>
    </div>
  );
}

export function VerifyBackupForm({ backupId }: { backupId: string }) {
  return (
    <ActionForm action={verifyBackupAction}>
      <input type="hidden" name="backupId" value={backupId} />
      <SubmitButton variant="small" pendingLabel="Verifying...">
        Verify
      </SubmitButton>
    </ActionForm>
  );
}

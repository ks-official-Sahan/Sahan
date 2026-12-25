"use client";

import type { ReactNode } from "react";

import ActionForm, { SubmitButton, useActionResult } from "@/components/admin/ui/ActionForm";
import { badgeDangerClass, badgeSuccessClass, badgeWarningClass, fieldClass } from "@/components/admin/ui/styles";
import { retrySetAsideWritesAction, updateDatabaseLimitsAction } from "@/lib/actions/settings";
import type { DatabaseLimits, FallbackArea } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

// Settings, "Database limits": what the Neon free plan has used, when the site
// starts to spare it, and which parts then work without the database
// (lib/neon/). Inputs are named by their path in the setting, as
// lib/settings/database-limits-form.ts reads them.

interface Range {
  min: number;
  max: number;
}

export interface DatabaseStatus {
  level: "normal" | "save" | "stop";
  hold: boolean;
  /** Share of each limit used, 1 = all of it. */
  used: { compute: number; transfer: number; storage: number };
  storageFull: boolean;
  /** When the last usage report came in (ms). Null: none yet. */
  reportedAt: number | null;
  /** The end of the billing period, as the report gave it. */
  periodEnd: string | null;
}

const HOLD_NOTE = "At 95% the site uses the database only for the daily jobs, until the next month. This cannot be changed.";

const LEVELS = {
  normal: { label: "Normal", badge: badgeSuccessClass, text: "Every part of the site uses the database." },
  save: {
    label: "Saving",
    badge: badgeWarningClass,
    text: "Scheduled jobs wake the database less often. Everything else uses it as usual.",
  },
  stop: {
    label: "Resting",
    badge: badgeWarningClass,
    text: "The public site works from kept copies, and new writes wait in a queue. Nothing is switched off. The admin still uses the database.",
  },
  hold: {
    label: "On hold",
    badge: badgeDangerClass,
    text: "95% is used. Nothing is switched off: the daily jobs run and save the waiting writes, and monitors record their checks once a day. The admin still uses the database, so use it sparingly.",
  },
} as const;

const AREAS: { area: FallbackArea; label: string; hint: string }[] = [
  { area: "chat", label: "Chat", hint: "The chatbot: conversations and ratings wait in the queue." },
  { area: "forms", label: "Forms", hint: "Contact, feedback and privacy requests wait in the queue. Message emails still go out at once." },
  { area: "email", label: "Email", hint: "Delivery records wait in the queue." },
  { area: "jobs", label: "Scheduled jobs", hint: "Scheduled jobs wake the database less often. This one starts at the saving level." },
  { area: "feeds", label: "Feeds", hint: "The GitHub feed API answers from a kept copy." },
  { area: "pages", label: "Pages", hint: "Public pages and media links use kept copies." },
];

// Rounded down, so a figure never shows a level as reached before the site acts on it.
const percent = (share: number) => `${Math.floor(share * 100)}%`;

// Fixed format in UTC: the server and the browser must render the same text.
const utc = (when: number | string) => `${new Date(when).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** A real checkbox as a switch, 24px. The help sits outside the label so it is not read as part of the name. */
function Switch({ name, label, hint, on }: { name: string; label: string; hint?: string; on: boolean }) {
  const id = `limits-${name}`;
  return (
    <div>
      <label htmlFor={id} className="flex min-h-6 cursor-pointer items-center gap-2.5 text-sm font-medium">
        <input
          id={id}
          type="checkbox"
          role="switch"
          name={name}
          defaultChecked={on}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="size-6 shrink-0 cursor-pointer accent-primary"
        />
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="ml-[2.125rem] mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A whole percent with the schema's range, its help and the message the action sent for it. */
function PercentField({ name, label, hint, value, range }: { name: string; label: string; hint: string; value: number; range: Range }) {
  const message = useActionResult().fieldErrors?.[name];
  const id = `limits-${name}`;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="number"
        inputMode="numeric"
        min={range.min}
        max={range.max}
        step={1}
        required
        defaultValue={value}
        aria-invalid={message ? true : undefined}
        aria-describedby={cn(`${id}-hint`, message && `${id}-error`)}
        className={cn(fieldClass, "mt-1.5 max-w-40 tabular-nums")}
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
        {hint}
      </p>
      {message ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function Group({ legend, note, children }: { legend: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 border-t border-border pt-5">
      <legend className="float-left mb-1 w-full text-sm font-semibold">{legend}</legend>
      {note ? <p className="clear-both text-xs text-muted-foreground">{note}</p> : null}
      <div className="clear-both space-y-4">{children}</div>
    </fieldset>
  );
}

function UsageLimit({
  name,
  legend,
  value,
  ranges,
}: {
  name: "compute" | "transfer";
  legend: string;
  value: DatabaseLimits["compute"];
  ranges: { save: Range; stop: Range };
}) {
  return (
    <Group legend={legend}>
      <Switch
        name={`${name}.enabled`}
        label={`Watch ${legend.toLowerCase()}`}
        hint="Off: this limit never changes how the site works, and its hold at 95% is off as well."
        on={value.enabled}
      />
      <div className="grid gap-4 s640:grid-cols-2">
        <PercentField
          name={`${name}.savePercent`}
          label="Start saving at %"
          hint={`${ranges.save.min} to ${ranges.save.max}. From here scheduled jobs wake the database less often.`}
          value={value.savePercent}
          range={ranges.save}
        />
        <PercentField
          name={`${name}.stopPercent`}
          label="Rest the database at %"
          hint={`${ranges.stop.min} to ${ranges.stop.max}, and higher than the saving level. ${HOLD_NOTE}`}
          value={value.stopPercent}
          range={ranges.stop}
        />
      </div>
    </Group>
  );
}

function Status({
  status,
  queue,
  budgetOff,
}: {
  status: DatabaseStatus | null;
  queue: { waiting: number; setAside: number } | null;
  budgetOff: boolean;
}) {
  const level = status ? LEVELS[status.hold ? "hold" : status.level] : null;
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold">Now</h3>
      {budgetOff ? (
        <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <code className="font-mono text-xs">NEON_BUDGET=off</code> is set, so the site ignores every limit below and always uses the database.
        </p>
      ) : null}
      {!status ? (
        <p className="text-sm text-muted-foreground">The usage could not be read just now. Reload the page to try again.</p>
      ) : status.reportedAt === null ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium">No usage reported yet</p>
          <p className="text-xs text-muted-foreground">
            A GitHub Actions workflow sends the usage. Its repository secret <code className="font-mono text-xs">CRON_SECRET</code> must be set for reports to
            arrive. Until then the site works as normal.
          </p>
        </div>
      ) : (
        <dl className="grid gap-x-8 gap-y-3 text-sm s640:grid-cols-2">
          <div className="s640:col-span-2">
            <dt className="text-xs font-medium text-muted-foreground">Level</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {level ? <span className={level.badge}>{level.label}</span> : null}
              <span>{level?.text}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Compute time used</dt>
            <dd className="mt-1 tabular-nums">{percent(status.used.compute)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Data transfer used</dt>
            <dd className="mt-1 tabular-nums">{percent(status.used.transfer)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Storage used</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 tabular-nums">
              {percent(status.used.storage)}
              {status.storageFull ? <span className={badgeWarningClass}>Above the warning level</span> : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Last reported</dt>
            <dd className="mt-1 tabular-nums">
              {utc(status.reportedAt)}
              {status.periodEnd ? <span className="block text-xs text-muted-foreground">The period ends {utc(status.periodEnd)}.</span> : null}
            </dd>
          </div>
        </dl>
      )}

      {queue ? (
        <div className="space-y-3">
          <dl className="grid gap-x-8 gap-y-3 text-sm s640:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Writes waiting</dt>
              <dd className="mt-1 tabular-nums">{queue.waiting}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Writes set aside</dt>
              <dd className="mt-1 tabular-nums">{queue.setAside}</dd>
            </div>
          </dl>
          {queue.setAside > 0 ? (
            <ActionForm action={retrySetAsideWritesAction} className="space-y-2">
              <p className="text-xs text-muted-foreground">
                A write is set aside when the database refuses it, so the writes behind it are not held up. Set-aside writes are kept for 30 days.
              </p>
              <SubmitButton variant="small" pendingLabel="Moving...">
                Try set-aside writes again
              </SubmitButton>
            </ActionForm>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          The queue of waiting writes cannot be read: Redis is not set up or did not answer. Without Redis every write goes directly to the database.
        </p>
      )}
    </div>
  );
}

export default function DatabaseLimitsForm({
  value,
  ranges,
  status,
  queue,
  budgetOff,
}: {
  value: DatabaseLimits;
  /** LIMIT_RANGE from lib/settings/schema.ts, passed in so this bundle does not carry the schemas. */
  ranges: { save: Range; stop: Range; warn: Range };
  /** Null: the usage could not be read. */
  status: DatabaseStatus | null;
  /** Null: no Redis, or it did not answer. */
  queue: { waiting: number; setAside: number } | null;
  budgetOff: boolean;
}) {
  return (
    <div className="space-y-8">
      <Status status={status} queue={queue} budgetOff={budgetOff} />

      <ActionForm action={updateDatabaseLimitsAction} className="space-y-6">
        <UsageLimit name="compute" legend="Compute time" value={value.compute} ranges={ranges} />
        <UsageLimit name="transfer" legend="Data transfer" value={value.transfer} ranges={ranges} />

        <Group legend="Storage">
          <Switch
            name="storage.enabled"
            label="Warn about storage"
            hint="Full storage does not stop the database, so this only warns the developers by email."
            on={value.storage.enabled}
          />
          <PercentField
            name="storage.warnPercent"
            label="Warn at %"
            hint={`${ranges.warn.min} to ${ranges.warn.max}.`}
            value={value.storage.warnPercent}
            range={ranges.warn}
          />
        </Group>

        <Group legend="Pace">
          <Switch
            name="pace"
            label="Start saving early when the month is running ahead"
            hint="Once a third of a limit is used, the site starts saving if use is ahead of the days gone by, so the allowance lasts to the end of the period. It never rests the database early."
            on={value.pace}
          />
        </Group>

        <Group
          legend="What keeps working without the database"
          note="While the database rests, each area that is on works from a queue or a kept copy. Turn one off and that area uses the database directly, even when it should rest."
        >
          {AREAS.map(({ area, label, hint }) => (
            <Switch key={area} name={`fallbacks.${area}`} label={label} hint={hint} on={value.fallbacks[area]} />
          ))}
        </Group>

        <SubmitButton variant="secondary" pendingLabel="Saving...">
          Save database limits
        </SubmitButton>
      </ActionForm>
    </div>
  );
}


import Icon from "@/components/icons/Icon";
import AiCheckButton from "@/components/admin/settings/AiCheckButton";
import { insetListClass, listFrameClass } from "@/components/admin/ui/styles";
import type { IntegrationGroup, IntegrationStatus } from "@/lib/admin/integrations";
import { scheduledText } from "@/lib/health/view";
import { cn } from "@/lib/utils";

// Server component: configured/reachable for each external service, grouped.
// Every state is spelled out in text next to its icon (no hover needed on a
// phone), and each row has an info button that opens a native popover
// (Popover API: works on tap and keyboard, closes on Escape or outside tap,
// no client JavaScript) with the environment variable names and what the
// check does. AI rows are checked only on demand (AiCheckButton, a small
// client island), since their only real check is a prompt that spends
// tokens. Never receives or renders a secret value.

const GROUP_ORDER: IntegrationGroup[] = ["Core", "Email", "Media", "AI", "SEO"];

function state(status: IntegrationStatus) {
  if (!status.configured) return { label: "Not configured", icon: "MinusCircle" as const, tone: "text-muted-foreground" };
  if (status.reachable === null && status.check) return { label: "Configured", icon: "CircleHelp" as const, tone: "text-muted-foreground" };
  if (status.reachable === null) return { label: "Configured, not checked", icon: "CircleHelp" as const, tone: "text-muted-foreground" };
  if (status.reachable) return { label: "Reachable", icon: "CheckCircle2" as const, tone: "text-success" };
  return { label: "Unreachable", icon: "XCircle" as const, tone: "text-destructive" };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

function Row({ status, scheduled }: { status: IntegrationStatus; scheduled: string | null }) {
  const { label, icon, tone } = state(status);
  const popoverId = `health-hint-${slug(status.name)}`;
  // Phones stack the state under the name; from 640px both are grid cells, so states and buttons line up down the list.
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm s640:grid-cols-[minmax(0,1fr)_11rem_6.5rem_auto] s640:px-5">
      <div className="min-w-0 space-y-0.5 s640:contents">
        <div className="min-w-0">
          <p className="font-medium">{status.name}</p>
          {status.configured && scheduled ? <p className="text-xs text-muted-foreground">{scheduled}</p> : null}
        </div>
        <p className={cn("flex items-center gap-1.5 text-xs", tone)}>
          <Icon lucideIconName={icon} className="size-3.5 shrink-0" />
          {label}
        </p>
      </div>
      {status.check && status.configured ? <AiCheckButton id={status.check} name={status.name} /> : <span />}
      <button
        type="button"
        popoverTarget={popoverId}
        className="-mr-2 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:size-11"
        aria-label={`About the ${status.name} check`}
        title={status.hint}
      >
        <Icon name="info-circle" className="size-4" />
      </button>
      <div
        id={popoverId}
        popover="auto"
        className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border bg-popover p-4 text-sm text-popover-foreground shadow-[var(--admin-pop)] backdrop:bg-black/20"
      >
        <p className="font-semibold">{status.name}</p>
        <p className={cn("mt-1 flex items-center gap-1.5 text-xs", tone)}>
          <Icon lucideIconName={icon} />
          {label}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{status.hint}</p>
      </div>
    </li>
  );
}

/**
 * `scheduled`: each integration's last scheduled check (design section 10), read once from health_state.
 * Leave it out where the schedule does not check these services; the rows then say nothing about it.
 * `foldUnconfigured`: services that are not set up move into a closed list, so the live ones lead.
 */
export default function IntegrationHealthPanel({
  statuses,
  scheduled,
  foldUnconfigured = false,
}: {
  statuses: IntegrationStatus[];
  scheduled?: Array<{ name: string; failures: number; checkedAt: Date | null }>;
  foldUnconfigured?: boolean;
}) {
  // On Settings the lists sit inside a section card, so they take the quiet outline.
  const listClass = scheduled ? insetListClass : `${listFrameClass} divide-y divide-border`;
  const byName = new Map((scheduled ?? []).map((result) => [result.name, result]));
  const row = (status: IntegrationStatus) => <Row key={status.name} status={status} scheduled={scheduled ? scheduledText(byName.get(status.name)) : null} />;
  const folded = foldUnconfigured ? statuses.filter((status) => !status.configured) : [];
  const groups = GROUP_ORDER.map((group) => ({ group, items: statuses.filter((status) => status.group === group && !folded.includes(status)) })).filter(
    ({ items }) => items.length > 0
  );
  const problems = statuses.filter((status) => status.configured && status.reachable === false).length;

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {statuses.filter((status) => status.configured).length} of {statuses.length} configured
        {problems > 0 ? (
          <span className="font-medium text-destructive">, {problems} unreachable</span>
        ) : null}
        . {scheduled ? "Results are cached for a minute. " : ""}AI providers are checked only when you press Check, which spends a few tokens.
      </p>
      {groups.map(({ group, items }) =>
        // One group needs no name of its own: the page's heading already says it.
        groups.length === 1 && !scheduled ? (
          <ul key={group} className={listClass}>
            {items.map(row)}
          </ul>
        ) : (
          <section key={group} aria-labelledby={`health-${group}`}>
            <h3 id={`health-${group}`} className="mb-2 text-xs font-medium text-muted-foreground">
              {group}
            </h3>
            <ul className={listClass}>{items.map(row)}</ul>
          </section>
        )
      )}
      {folded.length > 0 ? (
        <details>
          <summary className="admin-disclosure min-h-11 w-fit pr-2 text-sm">Not set up ({folded.length})</summary>
          <ul className={cn(listClass, "mt-2")}>{folded.map(row)}</ul>
        </details>
      ) : null}
    </div>
  );
}

import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import HistoryRestore from "@/components/admin/ai/HistoryRestore";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, cardClass, fieldClass, buttonVariants, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import { diffRows, historyItems, parseVersionParam, restorePreview, restoreTypedText, type DiffFacts, type RestoreTarget } from "@/lib/ai/admin/history";
import { factsNow } from "@/lib/ai/admin/chains-deps";
import { readSavedConfig } from "@/lib/ai/runtime";
import { getDeveloperMask } from "@/lib/auth/mask";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import type { RoleName } from "@/lib/auth/permissions";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { repos } from "@/lib/data";
import { cn } from "@/lib/utils";
import HistorySkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "AI history",
  robots: "noindex, nofollow, nocache",
};

type Query = Record<string, string | string[] | undefined>;
const REASON: Record<string, string> = { save: "Saved", restore: "Restored an earlier version", defaults: "Defaults restored" };

/** A stored version read for comparing or restoring: the parsed configuration, or why it cannot be used. */
async function loadVersion(version: number): Promise<{ ok: true; config: AiConfig } | { ok: false; reason: "missing" | "unreadable" }> {
  const row = await repos.aiConfig.version(version);
  if (!row) return { ok: false, reason: "missing" };
  const parsed = aiConfigSchema.safeParse(row.config);
  return parsed.success ? { ok: true, config: parsed.data } : { ok: false, reason: "unreadable" };
}

/** Two values of each changed setting, side by side. Phones fold the area into the setting's cell. */
function DiffTable({ caption, rows, before, after }: { caption: string; rows: ReturnType<typeof diffRows>; before: string; after: string }) {
  return (
    <div className={tableFrameClass}>
      <table className={tableClass}>
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-border bg-muted/40">
          <tr>
            <th scope="col" className={`${thClass} hidden s640:table-cell`}>Area</th>
            <th scope="col" className={thClass}>Setting</th>
            <th scope="col" className={thClass}>{before}</th>
            <th scope="col" className={thClass}>{after}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, index) => (
            <tr key={`${row.path}-${index}`}>
              <td className={`${tdClass} hidden text-muted-foreground s640:table-cell`}>{row.area}</td>
              <td className={`${tdClass} break-words font-medium`}>
                {row.label}
                <span className="mt-0.5 block text-xs font-normal text-muted-foreground s640:hidden">{row.area}</span>
              </td>
              <td className={`${tdClass} break-words text-muted-foreground`}>{row.before}</td>
              <td className={`${tdClass} break-words`}>{row.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Who({ who }: { who: { name: string | null; email: string | null; role: string | null } }) {
  return (
    <div className="space-y-0.5">
      <p className="font-medium">{who.name ?? "Unknown"}</p>
      {who.email ? (
        <p className="break-words text-xs text-muted-foreground">
          {who.email.split("@")[0]}
          <wbr />@{who.email.split("@").slice(1).join("@")}
        </p>
      ) : null}
      {who.role ? <p className="text-xs text-muted-foreground">{who.role}</p> : null}
    </div>
  );
}

async function AiHistoryContent({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await requirePermission("viewAi");
  const query = await searchParams;
  const canRestore = hasPermission(user, "manageAi");
  const compareA = parseVersionParam(query.a);
  const compareB = parseVersionParam(query.b);
  const restoreRaw = typeof query.restore === "string" ? query.restore : undefined;
  const restoreTarget: RestoreTarget | null = restoreRaw === "defaults" ? { kind: "defaults" } : parseVersionParam(restoreRaw) !== null ? { kind: "version", version: parseVersionParam(restoreRaw)! } : null;

  const [saved, stepUp, facts, rows, mask] = await Promise.all([
    readSavedConfig(),
    canRestore ? stepUpPanelState(user) : null,
    factsNow(),
    repos.aiConfig.history(100),
    getDeveloperMask(),
  ]);
  const ids = [...new Set(rows.flatMap((row) => (row.authorId ? [row.authorId] : [])))];
  const names = new Map((ids.length > 0 ? await repos.users.findRefs(ids) : []).map((found) => [found.id, { name: found.name, email: found.email }] as const));
  // A masked developer comes back as a super admin here; the real identity never leaves the server (lib/auth/mask.ts).
  const items = historyItems(rows, names, (person) => mask.present(user, { id: person.id, role: person.role as RoleName }));

  const readable = saved.kind !== "unreadable";
  const current = saved.kind === "saved" ? saved.saved : null;
  const currentVersion = current?.version ?? 0;
  const currentConfig: AiConfig = current ? current.config : {};
  const diffFacts: DiffFacts = facts;

  const compareLoaded = compareA && compareB && compareA !== compareB ? [await loadVersion(compareA), await loadVersion(compareB)] : null;
  const compareRows = compareLoaded && compareLoaded[0]!.ok && compareLoaded[1]!.ok ? diffRows(compareLoaded[0]!.config, compareLoaded[1]!.config, diffFacts) : null;

  const snapshot = restoreTarget?.kind === "version" ? await loadVersion(restoreTarget.version) : null;
  const snapshotConfig = snapshot?.ok ? snapshot.config : null;
  const preview =
    restoreTarget && canRestore && readable && (restoreTarget.kind === "defaults" || snapshotConfig)
      ? restorePreview(currentConfig, restoreTarget.kind === "defaults" ? null : snapshotConfig, (permission) => hasPermission(user, permission as never), diffFacts)
      : null;

  // With one author for every version, the name is said once above the list instead of on each row.
  const whoKey = (who: (typeof items)[number]["who"]) => `${who.name}|${who.email}|${who.role}`;
  const soleAuthor = items.length > 1 && new Set(items.map((item) => whoKey(item.who))).size === 1 ? items[0]!.who : null;

  // One version has nothing to be compared with. An old link with ?a=&b= still shows its answer.
  const compareAsked = compareA !== null && compareB !== null;
  const compare =
    items.length > 1 || compareLoaded ? (
      <section aria-labelledby="compare-heading" className="space-y-4">
        <div className={cn(cardClass, "p-4 s640:p-6")}>
          <h2 id="compare-heading" className="text-lg font-semibold tracking-tight">
            Compare two versions
          </h2>
          <form method="get" action="/admin/ai/history" className="mt-4 grid grid-cols-1 items-end gap-4 s640:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <label htmlFor="compare-a" className="text-sm font-medium">
                Version
              </label>
              <select id="compare-a" name="a" defaultValue={compareA ?? ""} className={`${fieldClass} mt-1.5`}>
                <option value="">Choose</option>
                {items.map((item) => (
                  <option key={item.version} value={item.version}>
                    Version {item.version}, {formatDateTime(item.at)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="compare-b" className="text-sm font-medium">
                Compared with
              </label>
              <select id="compare-b" name="b" defaultValue={compareB ?? ""} className={`${fieldClass} mt-1.5`}>
                <option value="">Choose</option>
                {items.map((item) => (
                  <option key={item.version} value={item.version}>
                    Version {item.version}, {formatDateTime(item.at)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={cn(buttonVariants.small, "h-11 justify-self-start")}>
              Compare
            </button>
          </form>
        </div>
        {compareA && compareB && compareA === compareB ? <p className="text-sm text-muted-foreground">Choose two different versions.</p> : null}
        {compareLoaded && (!compareLoaded[0]!.ok || !compareLoaded[1]!.ok) ? (
          <Notice tone="danger" alert>
            One of these versions is no longer kept or cannot be read by this release.
          </Notice>
        ) : null}
        {compareRows ? (
          compareRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">These two versions have the same settings.</p>
          ) : (
            <DiffTable caption={`Differences between version ${compareA} and version ${compareB}`} rows={compareRows} before={`Version ${compareA}`} after={`Version ${compareB}`} />
          )
        ) : null}
      </section>
    ) : null;

  return (
    <div className="space-y-8">
      <PageHeader
        title="AI history"
        description="The latest 100 changes to the AI setup, in UTC. A restore is saved as a new version, so it can be undone."
      />
      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <Notice tone="danger" alert>
          The saved AI setup could not be read, so nothing can be restored now.
        </Notice>
      ) : null}

      {restoreTarget && canRestore && readable ? (
        <section aria-labelledby="restore-heading" className={cn(cardClass, "space-y-5 p-4 s640:p-6")}>
          <h2 id="restore-heading" className="text-lg font-semibold tracking-tight">
            {restoreTarget.kind === "defaults" ? "Restore defaults" : `Restore version ${restoreTarget.version}`}
          </h2>
          {restoreTarget.kind === "version" && !snapshot?.ok ? (
            <p role="alert" className="text-sm text-destructive">
              {snapshot?.reason === "missing" ? "That version is no longer kept." : "That version cannot be read by this release, so it cannot be restored."}
            </p>
          ) : preview ? (
            <>
              <p className="text-sm text-muted-foreground">
                This is the difference between the current setup (version {currentVersion}) and the setup after the restore. Nothing changes until you confirm.
              </p>
              {preview.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Restoring changes nothing.</p>
              ) : (
                <DiffTable caption="Changes the restore makes" rows={preview.rows} before="Now" after="After restore" />
              )}
              {preview.kept.length > 0 ? (
                <p className="text-sm text-muted-foreground">
                  Only developers can restore {preview.kept.join(", ").toLowerCase()}. These keep their current values.
                </p>
              ) : null}
              {preview.blocked ? (
                <p role="alert" className="text-sm text-destructive">
                  A model limit in that version would sit above its provider&apos;s limit now. Nothing can be restored until the limits agree.
                </p>
              ) : preview.rows.length > 0 ? (
                <HistoryRestore
                  target={restoreTarget}
                  typedText={restoreTypedText(restoreTarget)}
                  expectedVersion={currentVersion}
                  explanation={
                    restoreTarget.kind === "defaults"
                      ? "Clears the Main chain and each purpose's choice. Providers and credentials stay as they are. This is saved as a new version."
                      : `Saved as a new version after ${currentVersion}. Version ${restoreTarget.version} stays in the history.`
                  }
                  actionLabel={restoreTarget.kind === "defaults" ? "Restore defaults" : `Restore version ${restoreTarget.version}`}
                  stepUp={stepUpPanelOf(stepUp)}
                />
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      {compareAsked ? compare : null}

      <section aria-labelledby="versions-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id="versions-heading" className="text-lg font-semibold tracking-tight">
              Versions
            </h2>
            {soleAuthor ? (
              <p className="break-words text-sm text-muted-foreground">
                All by {[soleAuthor.name ?? "Unknown", soleAuthor.email, soleAuthor.role].filter(Boolean).join(", ")}
              </p>
            ) : null}
          </div>
          {canRestore && readable ? (
            <Link href="/admin/ai/history?restore=defaults" className={buttonVariants.small}>
              Restore defaults
            </Link>
          ) : null}
        </div>
        {items.length === 0 ? (
          <EmptyState title="No changes yet" description="Each save of the AI setup appears here." />
        ) : (
          <div className={tableFrameClass}>
            <table className={tableClass}>
              <caption className="sr-only">Saved versions of the AI setup, newest first</caption>
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th scope="col" className={thClass}>Version</th>
                  <th scope="col" className={thClass}>What changed</th>
                  <th scope="col" className={`${thClass} hidden s640:table-cell`}>When</th>
                  {soleAuthor ? null : <th scope="col" className={`${thClass} hidden lg:table-cell`}>Who</th>}
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.version} className="transition-colors hover:bg-muted/40">
                    <td className={tdClass}>
                      <span className="block text-base font-semibold tabular-nums s640:inline">{item.version}</span>
                      {item.version === currentVersion ? <span className={`${badgeClass} mt-1 w-fit s640:ml-2 s640:mt-0`}>Current</span> : null}
                    </td>
                    <td className={`${tdClass} min-w-0 break-words`}>
                      <p className="font-medium first-letter:uppercase">{item.summary}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{REASON[item.reason] ?? item.reason}</p>
                      {/* Columns hidden on small screens are folded in here instead. */}
                      <p className="mt-1.5 text-xs text-muted-foreground s640:hidden">{formatDateTime(item.at)}</p>
                      {soleAuthor ? null : (
                        <div className="mt-1.5 text-xs lg:hidden">
                          <Who who={item.who} />
                        </div>
                      )}
                    </td>
                    <td className={`${tdClass} hidden whitespace-nowrap text-muted-foreground s640:table-cell`}>{formatDateTime(item.at)}</td>
                    {soleAuthor ? null : (
                      <td className={`${tdClass} hidden lg:table-cell`}>
                        <Who who={item.who} />
                      </td>
                    )}
                    <td className={`${tdClass} text-right`}>
                      {canRestore && readable && item.version !== currentVersion ? (
                        <Link href={`/admin/ai/history?restore=${item.version}`} className={buttonVariants.small}>
                          Restore<span className="sr-only"> version {item.version}</span>
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {compareAsked ? null : compare}
    </div>
  );
}

function stepUpPanelOf(state: Awaited<ReturnType<typeof stepUpPanelState>> | null) {
  return state ? { factors: state.factors, secondsLeft: state.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };
}

export default function AiHistoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<HistorySkeleton />}>
      <FreshState>
        <AiHistoryContent searchParams={searchParams} />
      </FreshState>
    </Suspense>
  );
}

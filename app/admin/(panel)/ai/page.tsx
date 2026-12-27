import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Status, StatusBand } from "@/components/admin/ui/StatusBand";
import { badgeSuccessClass, buttonVariants, cardClass, linkClass } from "@/components/admin/ui/styles";
import IntegrationHealthPanel from "@/components/admin/settings/IntegrationHealthPanel";
import { getAiHealth } from "@/lib/admin/integrations";
import { incidentSummary, liveIncidents } from "@/lib/health/view";
import { repos } from "@/lib/data";
import { overviewChains, SKIP_REASON_TEXT, type OverviewChain, type PurposeChain } from "@/lib/ai/chain-overview";
import { providerLabel } from "@/lib/ai/credentials/deps";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { limitMeters, meterText } from "@/lib/ai/activity/analytics";
import { limitUsage, loadAiRuntime, readSavedConfig } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { log } from "@/lib/log";
import { getSetting } from "@/lib/settings/service";
import { stepUpPanelState } from "@/lib/auth/step-up";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import { retiredSwitchVariables } from "@sahan-sac/ai-core/availability";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import AiSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "AI",
  robots: "noindex, nofollow, nocache",
};

const PURPOSE_TEXT: Record<PurposeChain["purpose"], { title: string; note: string }> = {
  blog: { title: "Blog", note: "Blog posts. The SEO and writing helpers follow this chain too." },
  chat: { title: "Chat", note: "The chatbot's answers to visitors." },
};

/** Where this order comes from. A fallback is not said here: it is in "Needs attention". */
function sourceText(chain: OverviewChain): string {
  if (chain.source === "saved") return `Saved configuration, version ${chain.version}.`;
  if (chain.source === "last_known") return `Version ${chain.version}, from before the saved configuration became unreadable.`;
  if (chain.source === "free_only") return "Free providers from the environment only.";
  return "Set by environment variables. No configuration is saved yet.";
}

type Skipped = OverviewChain["skipped"];

/** The models a chain leaves out, by reason: each reason is read once, with every provider it holds for. */
function LeftOut({ skipped }: { skipped: Skipped }) {
  const reasons = new Map<Skipped[number]["reason"], Map<string, Skipped>>();
  for (const skip of skipped) {
    const providers = reasons.get(skip.reason) ?? new Map<string, Skipped>();
    providers.set(skip.provider, [...(providers.get(skip.provider) ?? []), skip]);
    reasons.set(skip.reason, providers);
  }
  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold">Left out</h4>
      <dl className="space-y-3 text-sm">
        {[...reasons].map(([reason, providers]) => (
          <div key={reason}>
            <dt className="text-muted-foreground">{SKIP_REASON_TEXT[reason]}</dt>
            {[...providers].map(([id, skips]) => {
              const label = providerLabel(id) ?? id;
              const models = [...new Set(skips.flatMap((skip) => skip.model ?? []))];
              const details = [...new Set(skips.flatMap((skip) => skip.detail ?? []))];
              return (
                <dd key={id} className="mt-1">
                  {reason === "needs_paid_use" || reason === "trains_on_prompts" ? (
                    <Link href={`/admin/ai/providers/${id}#policy`} className={`${linkClass} inline-flex min-h-6 items-center`}>
                      <span className="sr-only">Review </span>
                      {label}
                    </Link>
                  ) : (
                    <span className="font-medium">{label}</span>
                  )}
                  {models.length > 0 ? <code className="block font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{models.join(", ")}</code> : null}
                  {details.map((detail) => (
                    <span key={detail} className="block text-xs text-muted-foreground">
                      {detail}
                    </span>
                  ))}
                </dd>
              );
            })}
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The providers a request tries, in order: the first answers, each next one only if those before it fail. */
function ChainCard({ chain }: { chain: OverviewChain }) {
  const text = PURPOSE_TEXT[chain.purpose];
  // Providers without a key are listed once, under Provider health; the rest were left out for a reason worth reading.
  const notSetUp = chain.skipped.filter((skip) => skip.reason === "not_configured").length;
  const leftOut = chain.skipped.filter((skip) => skip.reason !== "not_configured");
  return (
    <section aria-labelledby={`ai-${chain.purpose}`} className={`${cardClass} flex flex-col gap-5`}>
      <div className="space-y-1">
        <h3 id={`ai-${chain.purpose}`} className="text-base font-semibold">
          {text.title}
        </h3>
        <p className="text-sm text-muted-foreground">{text.note}</p>
      </div>
      {chain.entries.length > 0 ? (
        <ol>
          {chain.entries.map((entry, index) => (
            <li key={`${entry.group}-${entry.model ?? ""}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
              {index < chain.entries.length - 1 ? <span aria-hidden="true" className="absolute bottom-0 left-[0.8125rem] top-7 w-px bg-border" /> : null}
              <span
                aria-hidden="true"
                className={`grid size-[1.625rem] shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums ${index === 0 ? "border-success/40 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground"}`}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-semibold">{providerLabel(entry.group) ?? entry.name}</span>
                  {index === 0 ? <span className={badgeSuccessClass}>Answers now</span> : index === 1 ? <span className="text-xs text-muted-foreground">Next if it fails</span> : null}
                </p>
                {entry.model ? <code className="block break-all font-mono text-xs text-muted-foreground">{entry.model}</code> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="admin-dots rounded-lg border border-border px-4 py-5 text-sm">
          <span className="block font-semibold">No provider is configured</span>
          <span className="text-muted-foreground">Nothing answers this purpose yet, so requests show as unavailable until a provider is set up.</span>
        </p>
      )}
      {leftOut.length > 0 ? <LeftOut skipped={leftOut} /> : null}
      <p className="mt-auto border-t border-border pt-4 text-xs text-muted-foreground">
        {sourceText(chain)}
        {notSetUp > 0 ? ` ${notSetUp} more ${notSetUp === 1 ? "provider has" : "providers have"} no key.` : ""}
      </p>
    </section>
  );
}

async function AiOverviewContent() {
  const user = await requirePermission("viewAi");
  const chains = await overviewChains();
  // manageAi gates the unlock; every manageAiProviders holder also holds it (rbac test).
  const unlockable = hasPermission(user, "manageAi");
  const stepUp = unlockable ? await stepUpPanelState(user) : null;
  // The live check needs manageAi (design section 6); holders are developers and super admins.
  const canCheck = hasPermission(user, "manageAi");
  // The rows see saved credentials as configured too (ticket #139), so the Check button shows for them.
  const credentialed = await readCredentialedEnv();
  const statuses = getAiHealth(credentialed.env);
  // The chain rows (`chain:blog`, `chain:chat`) are not providers.
  const providers = statuses.filter((status) => !status.check?.startsWith("chain:"));
  const health = statuses.map((status) => {
    // A chain row describes the chain requests really use, not the one the environment alone would give.
    const chain = chains.find((each) => status.check === `chain:${each.purpose}`);
    const live = chain
      ? {
          configured: chain.entries.length > 0,
          hint: `${chain.entries.length > 0 ? `Tries ${chain.entries.map((entry) => entry.name).join(", then ")}.` : "No provider can answer."} Check runs the whole chain once, as a real request would.`,
        }
      : {};
    return { ...status, ...live, check: canCheck ? status.check : undefined };
  });
  // Names only: switch variables that a saved switch has replaced.
  const retired = retiredSwitchVariables(process.env, (await loadAiRuntime("chat")).switches);
  // Saved credentials that cannot be opened (ticket #137): names and the reason only, never key ids, hints or lengths.
  const unreadable = credentialed.unreadable.map((id) => providerLabel(id) ?? id);
  // Providers already answering chat that wait for a developer's decision on prompt training (ticket #139).
  const waiting = [...new Set(chains.flatMap((chain) => chain.entries.filter((entry) => entry.warning).map((entry) => entry.group)))].map(
    (id) => ({ id, label: BUILTIN_ADAPTERS.find((adapter) => adapter.id === id)?.label ?? id }),
  );
  // Limits at 80% or more, from the saved limits and this month's usage (one read, shared with the runtime's per-render cache).
  const saved = await readSavedConfig();
  const nearLimits = saved.kind === "saved" ? limitMeters(saved.saved.config.limits, (await limitUsage(saved.saved.config)) ?? { kind: "unreadable" }).filter((m) => m.state === "near" || m.state === "reached") : [];
  // Open Provider incidents (#144): each names its Provider, with the time and the error class, and links to that Provider.
  const incidents = liveIncidents(await repos.aiIncidents.open(), credentialed.env, saved.kind === "saved" ? saved.saved.config : {});
  // AI replies to visitors today against the site's daily limit (#169).
  const [{ dailyReplyLimit }, repliesToday] = await Promise.all([
    getSetting("chatbot.config"),
    repos.chatDaily.today(new Date()).catch((error: unknown) => {
      log.error("chat daily count could not be read", { error: error instanceof Error ? error.name : "unknown" });
      return null;
    }),
  ]);
  const keyReason = credentialed.keyProblem === "missing" ? "AI_CREDENTIALS_KEY is not set" : credentialed.keyProblem === "short" ? "AI_CREDENTIALS_KEY is shorter than 32 characters" : null;

  const fallback = chains.find((chain) => chain.source === "last_known" || chain.source === "free_only");
  const limitReached = repliesToday !== null && repliesToday >= dailyReplyLimit;
  const setUp = providers.filter((status) => status.configured).length;
  // A purpose nothing answers, or that has no second provider: the first thing to know on this page.
  const unanswered = chains.filter((chain) => chain.entries.length === 0).map((chain) => PURPOSE_TEXT[chain.purpose].title);
  const noBackup = chains.filter((chain) => new Set(chain.entries.map((entry) => entry.group)).size === 1).map((chain) => PURPOSE_TEXT[chain.purpose].title);
  const attention = unanswered.length > 0 || noBackup.length > 0 || Boolean(fallback) || unreadable.length > 0 || repliesToday === null || nearLimits.length > 0 || waiting.length > 0 || retired.length > 0;

  return (
    <div className="space-y-8">
      <PageHeader title="AI overview" description="Which provider answers each purpose now, which one is tried next if it fails, and what needs you." />

      <StatusBand>
        <Status id="ai-incidents-title" title="Provider incidents" figure={incidents.length} tone={incidents.length > 0 ? "text-destructive" : undefined}>
          {incidents.length === 0 ? (
            <p>No provider is failing now.</p>
          ) : (
            <ul className="space-y-1">
              {incidents.map((incident) => (
                <li key={incident.providerId}>
                  <Link href={`/admin/ai/providers/${incident.providerId}`} className={linkClass}>
                    {providerLabel(incident.providerId) ?? incident.providerId}
                  </Link>
                  : {incidentSummary(incident.startedAt, incident.lastError)}
                </li>
              ))}
            </ul>
          )}
        </Status>
        <Status
          id="ai-replies-title"
          title="Chatbot replies today"
          tone={limitReached ? "text-warning" : undefined}
          figure={
            repliesToday === null ? (
              "Unknown"
            ) : (
              <>
                {repliesToday.toLocaleString("en")} <span className="text-base text-muted-foreground">of {dailyReplyLimit.toLocaleString("en")}</span>
              </>
            )
          }
        >
          <p>{limitReached ? "Limit reached: visitors see the contact options until midnight UTC." : repliesToday === null ? "The count could not be read." : "Starts again at midnight UTC."}</p>
        </Status>
        <Status
          id="ai-setup-title"
          title="Providers set up"
          figure={
            <>
              {setUp} <span className="text-base text-muted-foreground">of {providers.length}</span>
            </>
          }
        >
          <Link href="/admin/ai/providers" className={`${linkClass} inline-flex min-h-6 items-center`}>
            Manage providers
          </Link>
        </Status>
      </StatusBand>

      {attention ? (
        <section aria-labelledby="ai-attention-title" className="space-y-3">
          <h2 id="ai-attention-title" className="text-base font-semibold">
            Needs attention
          </h2>
          {fallback ? (
            <Notice tone="danger" alert title={<h3 className="font-semibold">The saved configuration could not be read</h3>}>
              <p>{fallback.source === "last_known" ? `Using version ${fallback.version} from before.` : "Only free providers from the environment are used."}</p>
            </Notice>
          ) : null}
          {unanswered.length > 0 ? (
            <Notice tone="danger" title={<h3 className="font-semibold">Nothing answers {unanswered.join(" or ")}</h3>}>
              <p>
                Requests show as unavailable. Set up a provider on{" "}
                <Link href="/admin/ai/providers" className={linkClass}>
                  Providers
                </Link>
                .
              </p>
            </Notice>
          ) : null}
          {noBackup.length > 0 ? (
            <Notice tone="warning" title={<h3 className="font-semibold">{noBackup.join(" and ")}: only one provider can answer</h3>}>
              <p>
                If it fails, no other provider is tried. Add a second one on{" "}
                <Link href="/admin/ai/chains" className={linkClass}>
                  Chains
                </Link>
                {" "}or allow one that is left out below.
              </p>
            </Notice>
          ) : null}
          {unreadable.length > 0 ? (
            <Notice tone="danger" alert title={<h3 className="font-semibold">Saved credentials that cannot be opened</h3>}>
              <p>
                {unreadable.join(", ")}: the saved credential cannot be opened{keyReason ? ` because ${keyReason}` : " with the current key"}. The environment&apos;s key is used if there is one. Review them on{" "}
                <Link href="/admin/ai/providers" className={linkClass}>
                  Providers
                </Link>
                .
              </p>
            </Notice>
          ) : null}
          {repliesToday === null ? (
            <Notice tone="danger" alert title={<h3 className="font-semibold">Today&apos;s reply count could not be read</h3>}>
              <p>Until it can be, visitors see the contact options.</p>
            </Notice>
          ) : null}
          {nearLimits.length > 0 ? (
            <Notice tone="warning" title={<h3 className="font-semibold">Limits at 80% or more</h3>}>
              <ul className="space-y-1">
                {nearLimits.map((meter) => (
                  <li key={`${meter.scope}-${meter.providerId}-${meter.model ?? ""}-${meter.period}-${meter.metric}`}>
                    <Link href={`/admin/ai/providers/${meter.providerId}`} className={linkClass}>
                      {providerLabel(meter.providerId) ?? meter.providerId}
                      {meter.model ? ` / ${meter.model}` : ""}
                    </Link>{" "}
                    {meter.period === "daily" ? "Today" : "This month"}: {meterText(meter)}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {waiting.length > 0 ? (
            <Notice tone="warning" title={<h3 className="font-semibold">Providers waiting for a decision on prompt training</h3>}>
              <p>These already answer chat and keep running, with a warning, until a developer allows or blocks them. A provider added later starts blocked.</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {waiting.map((provider) => (
                  <li key={provider.id}>
                    <Link href={`/admin/ai/providers/${provider.id}#policy`} className={`${linkClass} inline-flex min-h-6 items-center`}>
                      {provider.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {retired.length > 0 ? (
            <Notice tone="warning" title={<h3 className="font-semibold">Environment variables with no effect</h3>}>
              <p>A saved switch replaces these, so they do nothing now. Remove them from your hosting settings.</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {retired.map((name) => (
                  <li key={name}>
                    <code className="break-all font-mono text-xs">{name}</code>
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="ai-order-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ai-order-title" className="text-base font-semibold">
            Who answers, in order
          </h2>
          <Link href="/admin/ai/chains" className={buttonVariants.small}>
            {canCheck ? "Change the order" : "See the chains"}
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {chains.map((chain) => (
            <ChainCard key={chain.purpose} chain={chain} />
          ))}
        </div>
      </section>

      <section aria-labelledby="ai-health-title" className="space-y-3">
        <h2 id="ai-health-title" className="text-base font-semibold">
          Provider health
        </h2>
        <IntegrationHealthPanel statuses={health} foldUnconfigured />
      </section>

      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
    </div>
  );
}

export default function AiOverview() {
  return (
    <Suspense fallback={<AiSkeleton />}>
      <FreshState>
        <AiOverviewContent />
      </FreshState>
    </Suspense>
  );
}

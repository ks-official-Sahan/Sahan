import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import IntegrationHealthPanel from "@/components/admin/settings/IntegrationHealthPanel";
import { getAiHealth } from "@/lib/admin/integrations";
import { incidentSummary, liveIncidents } from "@/lib/health/view";
import { repos } from "@/lib/data";
import { overviewChains, SKIP_REASON_TEXT, type ChainStep, type OverviewChain, type PurposeChain } from "@/lib/ai/chain-overview";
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

function SourceNote({ chain }: { chain: OverviewChain }) {
  if (chain.source === "saved") return <p className="text-sm text-muted-foreground">Saved configuration, version {chain.version}.</p>;
  if (chain.source === "last_known") return <p role="alert" className="text-sm text-destructive">The saved configuration could not be read. Using version {chain.version} from before.</p>;
  if (chain.source === "free_only") return <p role="alert" className="text-sm text-destructive">The saved configuration could not be read. Only free providers from the environment are used.</p>;
  return <p className="text-sm text-muted-foreground">Set by environment variables. No configuration is saved yet.</p>;
}

function Step({ label, step }: { label: string; step: ChainStep | null }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm">
        {step ? (
          <>
            <span className="font-semibold">{step.provider}</span>
            {step.model ? (
              <>
                {" "}
                <code className="font-mono text-xs text-muted-foreground">{step.model}</code>
              </>
            ) : null}
          </>
        ) : (
          "None"
        )}
      </dd>
    </div>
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
  const health = getAiHealth(credentialed.env).map((status) => {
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

  return (
    <div className="space-y-8">
      <PageHeader title="AI overview" description="Which provider answers each purpose now, and which one is tried next if it fails. Set by environment variables for now." />

      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}

      {unreadable.length > 0 ? (
        <section aria-labelledby="ai-unreadable-title" className={`${cardClass} space-y-3`}>
          <h2 id="ai-unreadable-title" className="text-base font-semibold">
            Saved credentials that cannot be opened
          </h2>
          <p role="alert" className="text-sm text-destructive">
            {unreadable.join(", ")}: the saved credential cannot be opened{keyReason ? ` because ${keyReason}` : " with the current key"}. The environment&apos;s key is used if there is one. Review them on Providers.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="ai-incidents-title" className={`${cardClass} space-y-3`}>
        <h2 id="ai-incidents-title" className="text-base font-semibold">
          Provider incidents
        </h2>
        {incidents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No provider is failing now.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {incidents.map((incident) => (
              <li key={incident.providerId}>
                <Link href={`/admin/ai/providers/${incident.providerId}`} className="font-semibold underline">
                  {providerLabel(incident.providerId) ?? incident.providerId}
                </Link>
                : {incidentSummary(incident.startedAt, incident.lastError)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ai-replies-title" className={`${cardClass} space-y-3`}>
        <h2 id="ai-replies-title" className="text-base font-semibold">
          Chatbot replies today
        </h2>
        {repliesToday === null ? (
          <p role="alert" className="text-sm text-destructive">Today&apos;s count could not be read. Until it can be, visitors see the contact options.</p>
        ) : (
          <p className="text-sm">
            <span className="font-semibold tabular-nums">
              {repliesToday.toLocaleString("en")} of {dailyReplyLimit.toLocaleString("en")}
            </span>
            <span className="text-muted-foreground">
              {repliesToday >= dailyReplyLimit ? " · Limit reached: visitors see the contact options until midnight UTC." : " · Starts again at midnight UTC."}
            </span>
          </p>
        )}
      </section>

      {nearLimits.length > 0 ? (
        <section aria-labelledby="ai-limits-title" className={`${cardClass} space-y-3`}>
          <h2 id="ai-limits-title" className="text-base font-semibold">
            Limits at 80% or more
          </h2>
          <ul className="space-y-2 text-sm">
            {nearLimits.map((meter) => (
              <li key={`${meter.scope}-${meter.providerId}-${meter.model ?? ""}-${meter.period}-${meter.metric}`}>
                <Link href={`/admin/ai/providers/${meter.providerId}`} className="font-semibold underline underline-offset-4">
                  {meter.providerId}
                  {meter.model ? ` / ${meter.model}` : ""}
                </Link>{" "}
                <span className="text-muted-foreground">
                  {meter.period === "daily" ? "Today" : "This month"}: {meterText(meter)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {waiting.length > 0 ? (
        <section aria-labelledby="ai-training-title" className={`${cardClass} space-y-3`}>
          <h2 id="ai-training-title" className="text-base font-semibold">
            Providers waiting for a decision on prompt training
          </h2>
          <p className="text-sm text-muted-foreground">
            These already answer chat and keep running, with a warning, until a developer allows or blocks them. A provider added later starts blocked.
          </p>
          <ul className="space-y-1 text-sm">
            {waiting.map((provider) => (
              <li key={provider.id}>
                <Link href={`/admin/ai/providers/${provider.id}`} className="underline underline-offset-4">
                  {provider.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-6 s768:grid-cols-2">
        {chains.map((chain) => {
          const text = PURPOSE_TEXT[chain.purpose];
          return (
            <section key={chain.purpose} aria-labelledby={`ai-${chain.purpose}`} className={`${cardClass} space-y-4`}>
              <div className="space-y-1">
                <h2 id={`ai-${chain.purpose}`} className="text-base font-semibold">
                  {text.title}
                </h2>
                <p className="text-sm text-muted-foreground">{text.note}</p>
              </div>
              {chain.now ? (
                <dl className="grid gap-4 s640:grid-cols-2">
                  <Step label="Answers now" step={chain.now} />
                  <Step label="Next" step={chain.next} />
                </dl>
              ) : (
                <EmptyState
                  title="No provider is configured"
                  description="Nothing answers this purpose yet, so requests show as unavailable until a provider is set up."
                  className="py-8"
                />
              )}
              {chain.now && !chain.next ? (
                <p className="text-sm text-muted-foreground">Only one provider is configured. If it fails, nothing else is tried.</p>
              ) : null}
              <SourceNote chain={chain} />
              {chain.skipped.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Skipped</h3>
                  <ul className="space-y-1 text-sm">
                    {chain.skipped.map((skip) => (
                      <li key={skip.provider}>
                        <span className="font-semibold">{skip.provider}</span>
                        {skip.model ? (
                          <>
                            {" "}
                            <code className="font-mono text-xs text-muted-foreground">{skip.model}</code>
                          </>
                        ) : null}
                        <span className="text-muted-foreground"> · {SKIP_REASON_TEXT[skip.reason]}</span>
                        {skip.detail ? <span className="block text-xs text-muted-foreground">{skip.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      <section aria-labelledby="ai-health-title" className={`${cardClass} space-y-4`}>
        <div className="space-y-1">
          <h2 id="ai-health-title" className="text-base font-semibold">
            Provider health
          </h2>
          <p className="text-sm text-muted-foreground">Configured status for each AI provider and chain, from saved credentials and the environment. A live check sends a short prompt and spends a few tokens.</p>
        </div>
        <IntegrationHealthPanel statuses={health} />
      </section>

      {retired.length > 0 ? (
        <section aria-labelledby="ai-retired-title" className={`${cardClass} space-y-3`}>
          <h2 id="ai-retired-title" className="text-base font-semibold">
            Environment variables with no effect
          </h2>
          <p className="text-sm text-muted-foreground">
            A saved switch replaces these, so they do nothing now. Remove them from your hosting settings.
          </p>
          <ul className="space-y-1 text-sm">
            {retired.map((name) => (
              <li key={name}>
                <code className="font-mono text-xs">{name}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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

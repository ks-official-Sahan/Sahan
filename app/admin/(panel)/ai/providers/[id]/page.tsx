import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ModelLimits, ProviderLimits, type ModelLimitRow } from "@/components/admin/ai/Limits";
import { StrictLimitsForm, type StrictUsed } from "@/components/admin/ai/StrictLimits";
import ModelPrices from "@/components/admin/ai/ModelPrices";
import ProviderPolicy from "@/components/admin/ai/ProviderPolicy";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass, linkClass } from "@/components/admin/ui/styles";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { builtInModels } from "@sahan-sac/ai-core/catalog";
import { mergeModels } from "@sahan-sac/ai-core/catalog-merge";
import { paidAllowed } from "@sahan-sac/ai-core/models";
import { SUBSCRIPTION_TOKEN_REASON, claudeEnvRefusal, isClaudeKeyProvider } from "@sahan-sac/ai-core/credentials";
import { getEnv } from "@/lib/env";
import { changedPrices } from "@sahan-sac/ai-core/config";
import { costAvailable } from "@/lib/ai/admin/limits";
import { defaultLimit } from "@sahan-sac/ai-core/limits";
import { strictUsage } from "@/lib/ai/strict/usage";
import { usageForLimits, usedBy } from "@/lib/ai/limits-usage";
import { repos } from "@/lib/data";
import { paidFor, trainingTerms } from "@sahan-sac/ai-core/policy";
import { chainCandidates } from "@sahan-sac/ai-core/adapters";
import { chatTrainingGate } from "@sahan-sac/ai-core/config";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { LIVE_LIST_ENDPOINTS } from "@sahan-sac/ai-core/live-models";
import { loadLiveModels } from "@/lib/ai/models/load";
import { incidentSummary, liveIncidents } from "@/lib/health/view";
import { readSavedConfig } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import ProviderDetailSkeleton from "./skeleton";

interface PageProps {
  params: Promise<{ id: string }>;
}

export const metadata = {
  title: "AI provider models",
  robots: "noindex, nofollow, nocache",
};

function liveNoteText(id: string, note: Awaited<ReturnType<typeof loadLiveModels>>): string {
  const when = note.checkedAt ? note.checkedAt.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
  switch (note.note) {
    case "address":
      return "This provider uses a saved address, so its live model list is not read. The built-in list is shown.";
    case "unavailable":
      return "The live model list could not be read, so the built-in list is shown.";
    case "not_checked":
      return LIVE_LIST_ENDPOINTS[id] ? "The live model list was not read: the provider is off or has no key." : "This provider has no model list endpoint, so the built-in list is shown.";
    case "stale":
      return `The live model list was not updated just now. Showing the list read ${when}.`;
    default:
      return `Live model list read ${when}.`;
  }
}

/** The limit that applies with nothing saved, where it comes from, and how to replace it (ticket #194). */
function DefaultLimitNote({ providerId, label }: { providerId: string; label: string }) {
  const found = defaultLimit(providerId);
  if (!found) {
    if (providerId !== "gemini" && providerId !== "nvidia") return null;
    return (
      <div className="max-w-[75ch] rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
        {label} publishes no figure for its free daily limit, so there is no default here. {providerId === "gemini" ? "AI Studio shows your project's own limits: enter them below." : "Enter one below if you know yours."}
      </div>
    );
  }
  const amounts = [found.daily.requests && `${found.daily.requests.toLocaleString("en-US")} requests`, found.daily.tokens && `${found.daily.tokens.toLocaleString("en-US")} tokens`].filter(Boolean).join(" or ");
  return (
    <div className="max-w-[75ch] rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
      <p>
        Default: {found.per === "model" ? "each model stops" : "the free models together stop"} after {amounts} a day (UTC). A daily limit saved below, for {label} or for one model, replaces it for that measure.
      </p>
      <p className="mt-1">
        {label} gives {found.official} (
        <a href={found.url} className={`${linkClass} inline-block min-h-6`} rel="noreferrer">
          its limits page
        </a>
        , read {found.checkedAt}).
      </p>
    </div>
  );
}

async function ProviderModelsContent({ params }: PageProps) {
  const user = await requirePermission("viewAi");
  const { id } = await params;
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === id)) notFound();
  const label = BUILTIN_ADAPTERS.find((adapter) => adapter.id === id)!.label;
  const canEdit = hasPermission(user, "manageAiProviders");
  const canEditModels = hasPermission(user, "manageAi");
  const [saved, live, stepUp, credentialed, openIncidents] = await Promise.all([readSavedConfig(), loadLiveModels(id), canEdit ? stepUpPanelState(user) : null, readCredentialedEnv(), repos.aiIncidents.open()]);
  const incident = liveIncidents(openIncidents, credentialed.env, saved.kind === "saved" ? saved.saved.config : {}).find((each) => each.providerId === id) ?? null;
  const readable = saved.kind !== "unreadable";
  const config = saved.kind === "saved" ? saved.saved.config : {};
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  const envPaid = paidAllowed(getEnv());
  const paidUse = paidFor(config, id, envPaid);
  const models = mergeModels({ builtIn: builtInModels(id), live: live.models, changed: changedPrices(config, id), paidUse });
  const saves = config.providers?.[id];
  const answerOf = (value: boolean | undefined) => (value === undefined ? "environment" : value ? "allowed" : "blocked");
  const terms = trainingTerms(id);
  // What the training answer means now: the same rule chat uses (chatTrainingGate), read with saved decisions.
  const candidate = chainCandidates(credentialed.env, "chat", BUILTIN_ADAPTERS, credentialed.saved).find((each) => each.id === id);
  const trainingNow = (() => {
    if (saves?.promptTraining === true) return "Allowed by a developer.";
    if (saves?.promptTraining === false) return "Blocked: chat does not send messages to it.";
    if (terms.verdict === "no") return "Not needed: its terms say it does not train on what we send.";
    if (!candidate || candidate.missing.length > 0) return "Not set up, so chat does not use it.";
    return chatTrainingGate(candidate, config) === "warning" ? "Already answering chat, so it runs with a warning until a developer decides." : "Blocked for chat until a developer allows it.";
  })();
  const paidNow = paidFor(config, id, envPaid) ? "allowed" : "not allowed";
  const stepUpProps = stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };
  const usage = await usageForLimits(readable ? config : null, { read: (from, to) => repos.aiActivity.usageBetween(from, to), now: new Date() });
  const providerLimits = config.limits?.providers?.[id] ?? {};
  const modelRows: ModelLimitRow[] = models.map((model) => ({
    id: model.id,
    label: model.label,
    limits: config.limits?.models?.[id]?.[model.id] ?? {},
    used: usedBy(usage, { providerId: id, model: model.id }),
    costAvailable: costAvailable(config, id, model.id, envPaid),
    cap: providerLimits,
  }));

  return (
    <div className="space-y-8">
      <PageHeader back={{ href: "/admin/ai/providers", label: "Providers" }} title={`${label} models`} description="The models this provider offers, their effort choices and prices. Prices are USD per million tokens." />

      {incident ? (
        <section aria-labelledby="provider-incident-title">
          <Notice
            tone="danger"
            alert
            title={
              <h2 id="provider-incident-title" className="font-semibold">
                Open incident
              </h2>
            }
          >
            <p>
              {label}: {incidentSummary(incident.startedAt, incident.lastError)}
            </p>
          </Notice>
        </section>
      ) : null}
      {isClaudeKeyProvider(id) ? (
        <p className="text-sm text-muted-foreground">
          Keys of one Claude organization share its rate limits, so a second key helps only when it belongs to another organization or when one key is revoked or has its own spend limit.
        </p>
      ) : null}
      {id === "anthropic-2" ? <p className="text-sm text-muted-foreground">This key always uses api.anthropic.com. ANTHROPIC_BASE_URL does not apply to it.</p> : null}
      {claudeEnvRefusal(id, credentialed.env) ? (
        <Notice tone="danger" alert>
          {SUBSCRIPTION_TOKEN_REASON} Not set up until the environment&apos;s credential is replaced.
        </Notice>
      ) : null}
      {stepUp && canEdit ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <Notice tone="danger" alert>
          The saved configuration could not be read, so prices cannot be changed here.
        </Notice>
      ) : null}
      <section aria-labelledby="models-list" className={`${cardClass} space-y-4`}>
        <h2 id="models-list" className="text-base font-semibold">
          Models
        </h2>
        <p className="text-sm text-muted-foreground">{liveNoteText(id, live)}</p>
        <ModelPrices providerId={id} models={models} version={version} canEdit={canEdit && readable} stepUp={stepUpProps} />
      </section>
      <section aria-labelledby="policy" className={`${cardClass} space-y-4`}>
        <h2 id="policy" className="text-base font-semibold">
          Paid use and prompt training
        </h2>
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          Terms: {terms.verdict === "no" ? "no training on what we send" : terms.verdict === "may" ? "may train on what we send" : "unknown"}.{" "}
          {terms.note}
          {terms.url ? (
            <>
              {" "}
              <a href={terms.url} className={`${linkClass} inline-block min-h-6`} rel="noreferrer">
                Terms page
              </a>{" "}
              (read {terms.checkedAt}).
            </>
          ) : null}
        </p>
        {isClaudeKeyProvider(id) ? <p className="text-sm">Claude Opus 5.6 needs 30-day data retention at Anthropic. Check your organization&apos;s retention setting before you use it.</p> : null}
        <div className="grid grid-cols-1 gap-6 s768:grid-cols-2">
          <ProviderPolicy providerId={id} label={label} field="paidUse" answer={answerOf(saves?.paidUse)} nowText={`paid use is ${paidNow}${saves?.paidUse === undefined ? " (from the environment)" : " (by a developer)"}.`} version={version} canEdit={canEdit && readable} stepUp={stepUpProps} />
          <ProviderPolicy providerId={id} label={label} field="promptTraining" answer={answerOf(saves?.promptTraining)} nowText={trainingNow} version={version} canEdit={canEdit && readable} stepUp={stepUpProps} />
        </div>
      </section>
      <section aria-labelledby="limits" className={`${cardClass} space-y-6`}>
        <div className="space-y-1">
          <h2 id="limits" className="text-base font-semibold">
            Usage limits
          </h2>
          <p className="text-sm text-muted-foreground">
            Requests, tokens and estimated cost, daily and monthly. Days and months are UTC. When a limit is reached, the next model takes over. Cost is an estimate: the provider&apos;s invoice is the truth.
          </p>
        </div>
        <DefaultLimitNote providerId={id} label={label} />
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{label} as a whole</h3>
          <ProviderLimits
            providerId={id}
            label={label}
            limits={providerLimits}
            used={usedBy(usage, { providerId: id })}
            costAvailable={costAvailable(config, id, null, envPaid)}
            version={version}
            canEdit={canEdit && readable}
            stepUp={stepUpProps}
          />
        </div>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Each model</h3>
          <p className="text-xs text-muted-foreground">A model&apos;s limit cannot be above the provider&apos;s. When the provider&apos;s limit is lowered later, the lower one applies.</p>
          <ModelLimits providerId={id} rows={modelRows} version={version} canEdit={canEditModels && readable} />
        </div>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Strict limits</h3>
          <StrictLimitsForm
            providerId={id}
            label={label}
            limits={config.limits?.strict?.[id] ?? null}
            used={await strictUsage(id, config)}
            version={version}
            canEdit={canEdit && readable}
            stepUp={stepUpProps}
            voyage={false}
          />
        </div>
      </section>
    </div>
  );
}

export default function ProviderModelsPage(props: PageProps) {
  return (
    <Suspense fallback={<ProviderDetailSkeleton />}>
      <FreshState>
        <ProviderModelsContent {...props} />
      </FreshState>
    </Suspense>
  );
}

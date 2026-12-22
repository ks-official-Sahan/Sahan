import { notFound } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";

import ModelPrices from "@/components/admin/ai/ModelPrices";
import ProviderPolicy from "@/components/admin/ai/ProviderPolicy";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { builtInModels } from "@sahan-sac/ai-core/catalog";
import { mergeModels } from "@sahan-sac/ai-core/catalog-merge";
import { paidAllowed } from "@sahan-sac/ai-core/models";
import { getEnv } from "@/lib/env";
import { changedPrices } from "@sahan-sac/ai-core/config";
import { paidFor, trainingTerms } from "@sahan-sac/ai-core/policy";
import { chainCandidates } from "@sahan-sac/ai-core/adapters";
import { chatTrainingGate } from "@sahan-sac/ai-core/config";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { LIVE_LIST_ENDPOINTS } from "@sahan-sac/ai-core/live-models";
import { loadLiveModels } from "@/lib/ai/models/load";
import { readSavedConfig } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import ProvidersSkeleton from "../skeleton";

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

async function ProviderModelsContent({ params }: PageProps) {
  const user = await requirePermission("viewAi");
  const { id } = await params;
  if (!BUILTIN_ADAPTERS.some((adapter) => adapter.id === id)) notFound();
  const label = BUILTIN_ADAPTERS.find((adapter) => adapter.id === id)!.label;
  const canEdit = hasPermission(user, "manageAiProviders");
  const [saved, live, stepUp, credentialed] = await Promise.all([readSavedConfig(), loadLiveModels(id), canEdit ? stepUpPanelState(user) : null, readCredentialedEnv()]);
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

  return (
    <div className="space-y-8">
      <PageHeader title={`${label} models`} description="The models this provider offers, their effort choices and prices. Prices are USD per million tokens." />
      <p className="text-sm">
        <Link href="/admin/ai/providers" className="underline underline-offset-4">
          Back to Providers
        </Link>
      </p>
      {stepUp && canEdit ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <p role="alert" className="text-sm text-destructive">
          The saved configuration could not be read, so prices cannot be changed here.
        </p>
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
        <p className="text-sm text-muted-foreground">
          Terms: {terms.verdict === "no" ? "no training on what we send" : terms.verdict === "may" ? "may train on what we send" : "unknown"}.{" "}
          {terms.note}
          {terms.url ? (
            <>
              {" "}
              <a href={terms.url} className="underline underline-offset-4" rel="noreferrer">
                Terms page
              </a>{" "}
              (read {terms.checkedAt}).
            </>
          ) : null}
        </p>
        {id === "anthropic" ? <p className="text-sm">Claude Opus 5.6 needs 30-day data retention at Anthropic. Check your organization&apos;s retention setting before you use it.</p> : null}
        <ProviderPolicy providerId={id} label={label} field="paidUse" answer={answerOf(saves?.paidUse)} nowText={`paid use is ${paidNow}${saves?.paidUse === undefined ? " (from the environment)" : " (by a developer)"}.`} version={version} canEdit={canEdit && readable} stepUp={stepUpProps} />
        <ProviderPolicy providerId={id} label={label} field="promptTraining" answer={answerOf(saves?.promptTraining)} nowText={trainingNow} version={version} canEdit={canEdit && readable} stepUp={stepUpProps} />
      </section>
    </div>
  );
}

export default function ProviderModelsPage(props: PageProps) {
  return (
    <Suspense fallback={<ProvidersSkeleton />}>
      <FreshState>
        <ProviderModelsContent {...props} />
      </FreshState>
    </Suspense>
  );
}

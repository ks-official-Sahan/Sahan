import { Metadata } from "next";
import { Suspense } from "react";

import KeyRotation from "@/components/admin/ai/KeyRotation";
import ProviderSwitches, { type ProviderRow } from "@/components/admin/ai/ProviderSwitches";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { providerOn, type AiConfig } from "@sahan-sac/ai-core/config";
import { paidAllowed } from "@sahan-sac/ai-core/models";
import { trainingTerms } from "@sahan-sac/ai-core/policy";
import { credentialFieldsOf } from "@sahan-sac/ai-core/credentials";
import type { AiEnv } from "@sahan-sac/ai-core/env";
import { SKIP_REASON_TEXT, overviewChains, type OverviewChain } from "@/lib/ai/chain-overview";
import { policyAnswer } from "@/lib/ai/admin/policy";
import { keyStatusOf } from "@/lib/ai/admin/reencrypt";
import { credentialView, storedFieldNames } from "@/lib/ai/credentials/core";
import { providerLabel } from "@/lib/ai/credentials/deps";
import { readCredentialRows, readCredentialedEnv } from "@/lib/ai/credentials/server";
import { lastKnownConfig, readSavedConfig } from "@/lib/ai/runtime";
import { getEnv } from "@/lib/env";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { cardClass, listFrameClass } from "@/components/admin/ui/styles";
import ProvidersSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "AI providers",
  robots: "noindex, nofollow, nocache",
};

const PURPOSE_LABEL = { blog: "Blog", chat: "Chat" } as const;

const requiredPresent = (env: AiEnv, id: string) => credentialFieldsOf(id).filter((field) => field.required).every((field) => Boolean((env as Record<string, unknown>)[field.name]));

/** One row per provider ai-core knows: its state, paid or free, and what each purpose does with it. Never a key. */
type BaseRow = Omit<ProviderRow, "credential">;

function rowsFor(chains: OverviewChain[], env: AiEnv, config: AiConfig): BaseRow[] {
  return BUILTIN_ADAPTERS.map((adapter) => {
    const purposes: ProviderRow["purposes"] = chains.map((chain) => {
      const entry = chain.entries.find((each) => each.group === adapter.id);
      const skip = chain.skipped.find((each) => each.provider === adapter.id);
      const text = entry?.warning
        ? "Answers with a warning until a developer decides on prompt training"
        : entry
          ? "Answers requests"
          : skip
            ? SKIP_REASON_TEXT[skip.reason]
            : "Not in this chain";
      return { label: PURPOSE_LABEL[chain.purpose], text, state: entry ? (entry.warning ? "warning" : "on") : "off" };
    });
    const answers = config.providers?.[adapter.id];
    const policies: ProviderRow["policies"] = [];
    // Paid use matters where a model can cost money: Gemini's text is free, its images are not.
    if (adapter.paid(env) || adapter.paidModel || adapter.id === "gemini" || answers?.paidUse !== undefined) {
      policies.push({ field: "paidUse", answer: policyAnswer(answers?.paidUse), emptyNow: paidAllowed(env) ? "allowed" : "not allowed" });
    }
    if (trainingTerms(adapter.id).verdict !== "no" || answers?.promptTraining !== undefined) {
      const answering = chains.some((chain) => chain.purpose === "chat" && chain.entries.some((entry) => entry.group === adapter.id && entry.warning));
      policies.push({ field: "promptTraining", answer: policyAnswer(answers?.promptTraining), emptyNow: answering ? "answers chat with a warning" : "not used for chat" });
    }
    // Switching this off would leave a purpose with no provider.
    const lastFor = chains
      .filter((chain) => chain.entries.some((each) => each.group === adapter.id) && chain.entries.every((each) => each.group === adapter.id))
      .map((chain) => PURPOSE_LABEL[chain.purpose]);
    return {
      id: adapter.id,
      label: adapter.label,
      paid: adapter.paid(env),
      on: providerOn(config, adapter.id),
      configured: adapter.missing(env).length === 0,
      developerOnly: false,
      purposes,
      policies,
      lastFor,
    };
  });
}

/** Voyage: a search provider. Never in a chain; its switch starts blocked. */
function searchRows(env: AiEnv, config: AiConfig): BaseRow[] {
  return [
    {
      id: "voyage",
      label: "Voyage",
      paid: null,
      on: providerOn(config, "voyage"),
      configured: requiredPresent(env, "voyage"),
      developerOnly: true,
      purposes: [{ label: "Search", text: "The chatbot's Knowledge", state: providerOn(config, "voyage") && requiredPresent(env, "voyage") ? "on" : "off" }],
      policies: [],
      lastFor: [],
    },
  ];
}

async function AiProvidersContent() {
  const user = await requirePermission("viewAi");
  const canManage = hasPermission(user, "manageAi");
  const canReveal = hasPermission(user, "manageAiProviders");
  const env = getEnv();
  const [chains, saved, stepUp, credentialed, rows] = await Promise.all([
    overviewChains(),
    readSavedConfig(),
    canManage ? stepUpPanelState(user) : null,
    readCredentialedEnv(),
    readCredentialRows(),
  ]);
  const readable = saved.kind !== "unreadable";
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  const shown = saved.kind === "saved" ? saved.saved.config : ((!readable && lastKnownConfig()?.config) || {});
  const runtimeEnv = credentialed.env;
  const keyStatus = keyStatusOf(rows, env.AI_CREDENTIALS_KEY, env.AI_CREDENTIALS_KEY_PREVIOUS);
  const keyProblem = keyStatus.keyProblem;
  const storedById = new Map((rows ?? []).map((row) => [row.providerId, { fields: storedFieldNames(row), hints: row.hints, updatedAt: row.updatedAt }]));
  const stepUpProps = stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };

  const withCredential = (row: BaseRow): ProviderRow => {
    const environmentConfigured = requiredPresent(env, row.id);
    return {
      ...row,
      credential: {
        providerId: row.id,
        label: row.label,
        view: credentialView({ providerId: row.id, stored: storedById.get(row.id) ?? null, environmentConfigured, canReveal }),
        canManage,
        canReveal,
        environmentConfigured,
        keyProblem,
        unreadable: credentialed.unreadable.includes(row.id) || credentialed.refused.includes(row.id) || keyStatus.unopenable.includes(row.id),
        stepUp: stepUpProps,
      },
    };
  };
  const chatRows = rowsFor(chains, runtimeEnv, shown).map(withCredential);
  const searchList = searchRows(runtimeEnv, shown).map(withCredential);
  const configured = chatRows.filter((row) => row.configured);
  const notConfigured = chatRows.filter((row) => !row.configured);
  const listProps = { version, canManage: canManage && readable, stepUp: stepUpProps };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Providers"
        description="What each provider does for the blog and the chatbot. A provider that is off is skipped by every chain from the next request."
      />

      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}

      {keyProblem ? (
        <Notice tone="danger" alert>
          <p>
            {keyProblem === "missing" ? "Saving credentials is off: AI_CREDENTIALS_KEY is not set." : "Saving credentials is off: AI_CREDENTIALS_KEY is shorter than 32 characters."} Credentials from the environment still work.
          </p>
        </Notice>
      ) : null}

      {!keyProblem && (keyStatus.previousSet || keyStatus.unopenable.length > 0 || keyStatus.readFailed) ? (
        <section aria-labelledby="key-rotation" className={`${cardClass} space-y-4`}>
          <h2 id="key-rotation" className="text-base font-semibold">
            Encryption key
          </h2>
          <KeyRotation
            previousSet={keyStatus.previousSet}
            previousProblem={keyStatus.previousProblem}
            readFailed={keyStatus.readFailed}
            removable={keyStatus.removable}
            needsPrevious={keyStatus.needsPrevious.length}
            unopenable={keyStatus.unopenable.map((id) => providerLabel(id) ?? id)}
            canReencrypt={canReveal}
            stepUp={stepUpProps}
          />
        </section>
      ) : null}

      <section aria-labelledby="providers-list" className="space-y-3">
        <h2 id="providers-list" className="text-base font-semibold">
          Set up{configured.length > 0 ? <span className="font-normal tabular-nums text-muted-foreground"> ({configured.length})</span> : null}
        </h2>
        {!readable ? (
          <Notice tone="danger" alert>
            <p>The saved configuration could not be read, so switches are unavailable. Requests use the last known setup or free providers only.</p>
          </Notice>
        ) : null}
        {configured.length > 0 ? (
          <div className={listFrameClass}>
            <ProviderSwitches rows={configured} {...listProps} />
          </div>
        ) : (
          <EmptyState title="No provider is set up" description="Open the list below, choose a provider and save its credential. Until then nothing answers." className="py-10" />
        )}
        {notConfigured.length > 0 ? (
          <details className={listFrameClass}>
            <summary className="admin-disclosure min-h-12 px-4 text-sm s640:px-6">Not configured ({notConfigured.length})</summary>
            <div className="border-t border-border">
              <ProviderSwitches rows={notConfigured} {...listProps} />
            </div>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="search-list" className="space-y-3">
        <div className="space-y-1">
          <h2 id="search-list" className="text-base font-semibold">
            Search
          </h2>
          <p className="text-sm text-muted-foreground">Optional. Search providers never answer a prompt and are never part of a chain.</p>
        </div>
        <div className={listFrameClass}>
          <ProviderSwitches rows={searchList} {...listProps} />
        </div>
      </section>
    </div>
  );
}

export default function AiProvidersPage() {
  return (
    <Suspense fallback={<ProvidersSkeleton />}>
      <FreshState>
        <AiProvidersContent />
      </FreshState>
    </Suspense>
  );
}

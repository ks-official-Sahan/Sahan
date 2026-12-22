import { Metadata } from "next";
import { Suspense } from "react";

import ProviderSwitches, { type ProviderRow } from "@/components/admin/ai/ProviderSwitches";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { providerOn, type AiConfig } from "@sahan-sac/ai-core/config";
import { SKIP_REASON_TEXT, overviewChains, type OverviewChain } from "@/lib/ai/chain-overview";
import { lastKnownConfig, readSavedConfig } from "@/lib/ai/runtime";
import { getEnv } from "@/lib/env";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { cardClass } from "@/components/admin/ui/styles";
import ProvidersSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "AI providers",
  robots: "noindex, nofollow, nocache",
};

const PURPOSE_LABEL = { blog: "Blog", chat: "Chat" } as const;

/** One row per provider ai-core knows: its state, paid or free, and what each purpose does with it. Never a key. */
function rowsFor(chains: OverviewChain[], env: ReturnType<typeof getEnv>, config: AiConfig): ProviderRow[] {
  return BUILTIN_ADAPTERS.map((adapter) => {
    const purposes = chains.map((chain) => {
      const entry = chain.entries.find((each) => each.group === adapter.id);
      const skip = chain.skipped.find((each) => each.provider === adapter.id);
      const text = entry ? "Answers requests" : skip ? SKIP_REASON_TEXT[skip.reason] : "Not in this chain";
      return { label: PURPOSE_LABEL[chain.purpose], text };
    });
    // Switching this off would leave a purpose with no provider.
    const lastFor = chains
      .filter((chain) => chain.entries.some((each) => each.group === adapter.id) && chain.entries.every((each) => each.group === adapter.id))
      .map((chain) => PURPOSE_LABEL[chain.purpose]);
    return { id: adapter.id, label: adapter.label, paid: adapter.paid(env), on: providerOn(config, adapter.id), configured: adapter.missing(env).length === 0, purposes, lastFor };
  });
}

async function AiProvidersContent() {
  const user = await requirePermission("viewAi");
  const canManage = hasPermission(user, "manageAi");
  const env = getEnv();
  const [chains, saved, stepUp] = await Promise.all([overviewChains(), readSavedConfig(), canManage ? stepUpPanelState(user) : null]);
  const readable = saved.kind !== "unreadable";
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  const shown = saved.kind === "saved" ? saved.saved.config : ((!readable && lastKnownConfig()?.config) || {});
  const rows = rowsFor(chains, env, shown);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Providers"
        description="Each provider's state, whether it uses paid use, and what each purpose does with it. A provider that is off is skipped by every chain from the next request."
      />

      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}

      <section aria-labelledby="providers-list" className={`${cardClass} space-y-4`}>
        <h2 id="providers-list" className="text-base font-semibold">
          Providers
        </h2>
        {!readable ? (
          <p role="alert" className="text-sm text-destructive">
            The saved configuration could not be read, so switches are unavailable. Requests use the last known setup or free providers only.
          </p>
        ) : null}
        <ProviderSwitches
          rows={rows}
          version={version}
          canManage={canManage && readable}
          stepUp={stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 }}
        />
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

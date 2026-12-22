import { Metadata } from "next";
import { Suspense } from "react";

import ChainEditor, { type RunningEntry } from "@/components/admin/ai/ChainEditor";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import type { AiConfig } from "@sahan-sac/ai-core/config";
import type { ChainItem } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";
import { chainSaveDeps, factsNow } from "@/lib/ai/admin/chains-deps";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { readSavedConfig } from "@/lib/ai/runtime";
import ChainsSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Chains",
  robots: "noindex, nofollow, nocache",
};

const PURPOSES: readonly TextPurpose[] = ["blog", "chat"];

/** The Default chain as a starting point: the blog order, then any chat-only model. */
async function defaultItems(config: AiConfig): Promise<ChainItem[]> {
  const without: AiConfig = { ...config, chains: { ...(config.chains ?? {}), main: undefined } };
  const seen = new Set<string>();
  const items: ChainItem[] = [];
  for (const purpose of PURPOSES) {
    for (const entry of await chainSaveDeps.resolve(without, purpose)) {
      const key = `${entry.group}/${entry.model}`;
      if (entry.model === null || seen.has(key)) continue;
      seen.add(key);
      items.push(entry.effort ? { provider: entry.group, model: entry.model, effort: entry.effort } : { provider: entry.group, model: entry.model });
    }
  }
  return items;
}

async function ChainsContent() {
  const user = await requirePermission("viewAi");
  const canManage = hasPermission(user, "manageAi");
  const [saved, stepUp, facts] = await Promise.all([readSavedConfig(), canManage ? stepUpPanelState(user) : null, factsNow()]);
  const readable = saved.kind !== "unreadable";
  const config: AiConfig = saved.kind === "saved" ? saved.saved.config : {};
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  const mainSaved = config.chains?.main;
  const initial = mainSaved ?? (await defaultItems(config));
  const running = {
    blog: (await chainSaveDeps.resolve(config, "blog")) as RunningEntry[],
    chat: (await chainSaveDeps.resolve(config, "chat")) as RunningEntry[],
  };
  const stepUpProps = stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };

  return (
    <div className="space-y-8">
      <PageHeader title="Chains" description="The order providers and models are tried in. One saved Main chain applies to every purpose that follows it. A skipped entry stays here with its reason." />
      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <p role="alert" className="text-sm text-destructive">
          The saved configuration could not be read, so the chain cannot be changed. Requests use the last known setup or free providers only.
        </p>
      ) : null}
      <section aria-labelledby="main-chain" className={`${cardClass} space-y-4`}>
        <h2 id="main-chain" className="text-base font-semibold">
          Main chain
        </h2>
        <ChainEditor
          key={version}
          initial={initial}
          source={mainSaved ? "saved" : "default"}
          facts={facts}
          config={config}
          running={running}
          version={version}
          canManage={canManage && readable}
          stepUp={stepUpProps}
        />
      </section>
    </div>
  );
}

export default function AiChainsPage() {
  return (
    <Suspense fallback={<ChainsSkeleton />}>
      <FreshState>
        <ChainsContent />
      </FreshState>
    </Suspense>
  );
}

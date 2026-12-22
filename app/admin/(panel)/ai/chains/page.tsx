import { Metadata } from "next";
import { Suspense } from "react";

import ChainsPanel from "@/components/admin/ai/ChainsPanel";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import type { AiConfig, ChainEntry } from "@sahan-sac/ai-core/config";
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

/** Entries as chain items, skipping any without a model. */
function itemsOf(entries: readonly ChainEntry[]): ChainItem[] {
  return entries.flatMap((entry): ChainItem[] => {
    if (entry.model === null) return [];
    return entry.effort ? [{ provider: entry.group, model: entry.model, effort: entry.effort }] : [{ provider: entry.group, model: entry.model }];
  });
}

async function ChainsContent() {
  const user = await requirePermission("viewAi");
  const canManage = hasPermission(user, "manageAi");
  const [saved, stepUp, facts] = await Promise.all([readSavedConfig(), canManage ? stepUpPanelState(user) : null, factsNow()]);
  const readable = saved.kind !== "unreadable";
  const config: AiConfig = saved.kind === "saved" ? saved.saved.config : {};
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  // The Default chain: what each purpose runs with no chain parts saved (the starting point for every list).
  const withoutChains: AiConfig = { ...config, chains: undefined };
  const defaults = {
    blog: await chainSaveDeps.resolve(withoutChains, "blog"),
    chat: await chainSaveDeps.resolve(withoutChains, "chat"),
  };
  const running = {
    blog: await chainSaveDeps.resolve(config, "blog"),
    chat: await chainSaveDeps.resolve(config, "chat"),
  };
  const starts = {
    main: itemsOf([...defaults.blog, ...defaults.chat.filter((entry) => !defaults.blog.some((each) => each.group === entry.group && each.model === entry.model))]),
    blog: itemsOf(running.blog),
    chat: itemsOf(running.chat),
  };
  const stepUpProps = stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };

  return (
    <div className="space-y-8">
      <PageHeader title="Chains" description="The order providers and models are tried in. The Main chain applies to every purpose that follows it. Blog and chat can follow Main, use the Default chain, or have their own. A skipped entry stays here with its reason." />
      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <p role="alert" className="text-sm text-destructive">
          The saved configuration could not be read, so the chains cannot be changed. Requests use the last known setup or free providers only.
        </p>
      ) : null}
      <ChainsPanel
        // Only a change to the saved chains starts the editor again: another setting saved meanwhile keeps unsaved edits.
        key={JSON.stringify(config.chains ?? {})}
        facts={facts}
        config={config}
        version={version}
        saved={config.chains ?? {}}
        starts={starts}
        defaults={defaults}
        running={running}
        canManage={canManage && readable}
        stepUp={stepUpProps}
      />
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

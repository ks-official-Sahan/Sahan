import { Metadata } from "next";
import { Suspense } from "react";

import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { overviewChains, SKIP_REASON_TEXT, type ChainStep, type OverviewChain, type PurposeChain } from "@/lib/ai/chain-overview";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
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

  return (
    <div className="space-y-8">
      <PageHeader title="AI overview" description="Which provider answers each purpose now, and which one is tried next if it fails. Set by environment variables for now." />

      {stepUp ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}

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
                <p className="text-sm text-muted-foreground">Only one provider is configured. If it fails, requests have no fallback.</p>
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
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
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

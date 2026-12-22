import Link from "next/link";
import { Suspense } from "react";

import VoyagePreparation from "@/components/admin/chatbot/VoyagePreparation";
import { StrictLimitsForm } from "@/components/admin/ai/StrictLimits";
import StepUpPanel from "@/components/admin/ai/StepUpPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { readSavedConfig } from "@/lib/ai/runtime";
import { strictUsage } from "@/lib/ai/strict/usage";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";

// Voyage's detail page (ticket #152). Its credential and on/off switch stay on the Providers list, under Search.
// Only the strict limits live here: developers change them after the MFA window; others read them.

export const metadata = {
  title: "Voyage",
  robots: "noindex, nofollow, nocache",
};

async function VoyageContent() {
  const user = await requirePermission("viewAi");
  const canEdit = hasPermission(user, "manageAiProviders");
  const [saved, stepUp] = await Promise.all([readSavedConfig(), canEdit ? stepUpPanelState(user) : null]);
  const readable = saved.kind !== "unreadable";
  const config = saved.kind === "saved" ? saved.saved.config : {};
  const version = saved.kind === "saved" ? saved.saved.version : 0;
  const stepUpProps = stepUp ? { factors: stepUp.factors, secondsLeft: stepUp.secondsLeft } : { factors: { totp: false, passkey: false }, secondsLeft: 0 };

  return (
    <div className="space-y-8">
      <PageHeader title="Voyage" description="Voyage makes embeddings and ranks search results. It never answers a prompt." />
      <p className="text-sm">
        <Link href="/admin/ai/providers" className="underline underline-offset-4">
          Back to Providers
        </Link>
      </p>
      {stepUp && canEdit ? <StepUpPanel secondsLeft={stepUp.secondsLeft} factors={stepUp.factors} /> : null}
      {!readable ? (
        <p role="alert" className="text-sm text-destructive">
          The saved configuration could not be read, so strict limits cannot be changed here.
        </p>
      ) : null}
      <VoyagePreparation />
      <section aria-labelledby="strict" className={`${cardClass} space-y-4`}>
        <h2 id="strict" className="text-base font-semibold">
          Strict limits
        </h2>
        <StrictLimitsForm
          providerId="voyage"
          label="Voyage"
          limits={config.limits?.strict?.voyage ?? null}
          used={await strictUsage("voyage", config)}
          version={version}
          canEdit={canEdit && readable}
          stepUp={stepUpProps}
          voyage
        />
      </section>
    </div>
  );
}

export default function VoyagePage() {
  return (
    <Suspense fallback={null}>
      <FreshState>
        <VoyageContent />
      </FreshState>
    </Suspense>
  );
}

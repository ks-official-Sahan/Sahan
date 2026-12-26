import { storageAccountsFromEnv } from "@sahan-sac/media-kit/accounts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import MediaAccounts from "@/components/admin/media/accounts/MediaAccounts";
import FreshState from "@/components/admin/ui/FreshState";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { repos } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { accountView } from "@/lib/media/accounts/core";
import { mediaKeyStatus } from "@/lib/media/key-status";
import { usageView } from "@/lib/media/usage/view";
import { siteOriginsFromEnv } from "@/lib/site/active-url";
import AccountsSkeleton from "./skeleton";

/** "Measure now" and the connection test ask the service from this page's actions. */
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Media accounts",
  robots: "noindex, nofollow, nocache",
};

async function AccountsContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "manageMediaAccounts")) return notFound();

  const canReveal = hasPermission(user, "revealMediaCredentials");
  const env = getEnv();
  const [rows, recorded, stepUp] = await Promise.all([repos.mediaAccounts.list(), repos.media.bytesByAccount(), stepUpPanelState(user)]);

  // Only views go to the browser: a row holds sealed text, and an Environment account holds its keys.
  return (
    <MediaAccounts
      accounts={rows.map((row) => accountView(row, canReveal))}
      usage={usageView({ rows, environment: storageAccountsFromEnv(process.env).accounts, recorded })}
      keys={mediaKeyStatus(rows, env.MEDIA_CREDENTIALS_KEY, env.MEDIA_CREDENTIALS_KEY_PREVIOUS)}
      canReveal={canReveal}
      siteOrigin={siteOriginsFromEnv()[0]}
      stepUp={stepUp}
    />
  );
}

export default function MediaAccountsPage() {
  return (
    <Suspense fallback={<AccountsSkeleton />}>
      <FreshState>
        <AccountsContent />
      </FreshState>
    </Suspense>
  );
}

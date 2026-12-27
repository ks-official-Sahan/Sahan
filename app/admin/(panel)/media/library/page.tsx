import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import MediaLibrary from "@/components/admin/media/MediaLibrary";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import FreshState from "@/components/admin/ui/FreshState";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { mediaAccountOptions } from "@/lib/media/account-options-now";
import LibrarySkeleton from "./skeleton";

/** Without QStash a move started here runs after the action. */
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Media library",
  robots: "noindex",
};

async function LibraryPageContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();

  const canManage = hasPermission(user, "manageMediaAccounts");
  const [accounts, stepUp] = await Promise.all([mediaAccountOptions(), canManage ? stepUpPanelState(user) : null]);

  return (
    <div className="space-y-8">
      <PageHeader title="Library" description="Every file: uploads, and the photos and music that belong to the site itself." />
      <MediaLibrary accounts={accounts} canUpload={hasPermission(user, "uploadMedia")} canSync={canManage} moveStepUp={stepUp} />
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<LibrarySkeleton />}>
      <FreshState>
        <LibraryPageContent />
      </FreshState>
    </Suspense>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import MediaLibrary from "@/components/admin/media/MediaLibrary";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "Media",
  robots: "noindex",
};

async function MediaPageContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();

  return (
    <div className="space-y-8">
      <PageHeader title="Media" description="Search, upload and manage images and documents." />
      <MediaLibrary canUpload={hasPermission(user, "uploadMedia")} />
    </div>
  );
}

export default function MediaPage() {
  return (
    <Suspense fallback={<PanelLoading variant="cards" />}>
      <FreshState>
        <MediaPageContent />
      </FreshState>
    </Suspense>
  );
}

import { notFound } from "next/navigation";
import { Suspense } from "react";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";
import FeedbackDetail from "@/components/admin/feedback/FeedbackDetail";

interface PageProps {
  params: Promise<{ id: string }>;
}

export const metadata = {
  title: "Feedback Details",
};

async function FeedbackDetailPageContent({ params }: PageProps) {
  const user = await requirePermission("feedback:read");
  const { id } = await params;
  const row = await repos.feedback.get(id);
  if (!row) notFound();

  return <FeedbackDetail row={row} canModerate={hasPermission(user, "feedback:approve")} />;
}

export default function FeedbackDetailPage(props: PageProps) {
  return (
    <Suspense fallback={<PanelLoading variant="detail" />}>
      <FreshState>
        <FeedbackDetailPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

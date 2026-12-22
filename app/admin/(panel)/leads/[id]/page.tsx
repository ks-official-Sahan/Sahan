import { notFound } from "next/navigation";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { getInquiry } from "@/lib/inquiries/service";
import { LeadDetail } from "@/components/admin/leads/LeadDetail";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import LeadDetailSkeleton from "./skeleton";

interface PageProps {
  params: Promise<{
    id: string;
  }>;
}

export const metadata = {
  title: "Lead Details",
};

async function LeadDetailPageContent({ params }: PageProps) {
  const user = await requirePermission("viewLeads");

  const { id } = await params;
  const inquiry = await getInquiry(id);

  if (!inquiry) {
    notFound();
  }

  return <LeadDetail inquiry={inquiry} canViewChats={hasPermission(user, "viewChatHistory")} />;
}

export default function LeadDetailPage(props: Parameters<typeof LeadDetailPageContent>[0]) {
  return (
    <Suspense fallback={<LeadDetailSkeleton />}>
      <FreshState>
        <LeadDetailPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

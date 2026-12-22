import { notFound } from "next/navigation";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { getInquiry } from "@/lib/inquiries/service";
import { LeadDetail } from "@/components/admin/leads/LeadDetail";
import LeadDraftAnswers from "@/components/admin/leads/LeadDraftAnswers";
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
  const [inquiry, drafts] = await Promise.all([getInquiry(id), repos.draftAnswers.forLead(id)]);

  if (!inquiry) {
    notFound();
  }

  return (
    <LeadDetail inquiry={inquiry} canViewChats={hasPermission(user, "viewChatHistory")}>
      <LeadDraftAnswers inquiryId={inquiry.id} drafts={drafts} canTrain={hasPermission(user, "manageChatbotTraining")} />
    </LeadDetail>
  );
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

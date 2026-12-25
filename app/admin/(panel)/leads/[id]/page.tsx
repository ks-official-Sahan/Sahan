import { notFound } from "next/navigation";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { getInquiry } from "@/lib/inquiries/service";
import { LeadDetail } from "@/components/admin/leads/LeadDetail";
import LeadDraftAnswers from "@/components/admin/leads/LeadDraftAnswers";
import { leadMayBeUsed } from "@/lib/chatbot/improve/lead";
import { aiUsesNow } from "@/lib/chatbot/improve/switches";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import LeadDetailSkeleton from "./skeleton";

interface PageProps {
  params: Promise<{
    id: string;
  }>;
}

// The AI proposal of a draft answer runs inside this page's function.
export const maxDuration = 60;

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

  const canTrain = hasPermission(user, "manageChatbotTraining");
  const canPropose = canTrain && leadMayBeUsed(inquiry.source) && (await aiUsesNow()).leadDrafts;

  return (
    <LeadDetail inquiry={inquiry} canViewChats={hasPermission(user, "viewChatHistory")}>
      <LeadDraftAnswers inquiryId={inquiry.id} drafts={drafts} canTrain={canTrain} canPropose={canPropose} />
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

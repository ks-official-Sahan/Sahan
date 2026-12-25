import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth/dal";
import { listInquiries } from "@/lib/inquiries/service";
import { parseTrainingFilter, trainingIds, type TrainingStatuses } from "@/lib/chatbot/knowledge/tags";
import { repos } from "@/lib/data";
import { LeadsList } from "@/components/admin/leads/LeadsList";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import LeadsSkeleton from "./skeleton";

interface PageProps {
  searchParams: Promise<{
    status?: string;
    source?: string;
    search?: string;
    training?: string;
    page?: string;
  }>;
}

export const metadata = {
  title: "Leads",
};

async function LeadsPageContent({ searchParams }: PageProps) {
  await requirePermission("viewLeads");

  const params = await searchParams;
  const status = (["NEW", "CONTACTED", "CLOSED", "SPAM"] as const).includes(params.status as any)
    ? (params.status as "NEW" | "CONTACTED" | "CLOSED" | "SPAM")
    : undefined;
  // Only one source is filterable: data requests carry a one-month reply deadline.
  const source = params.source === "privacy-request" ? params.source : undefined;
  const search = params.search || "";
  const page = Math.max(1, parseInt(params.page || "1", 10));
  const limit = 50;
  const offset = (page - 1) * limit;

  // A lead is never in the Knowledge itself: the tag means a Draft answer written from it was approved.
  const training: TrainingStatuses = Object.fromEntries((await repos.knowledge.leadsUsed()).map((id) => [id, "used" as const]));
  const trainingFilter = parseTrainingFilter(params.training);

  const { rows, total } = await listInquiries({
    status,
    source,
    search: search || undefined,
    ids: trainingIds(training, trainingFilter),
    limit,
    offset,
  });

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        <p className="mt-1 text-sm text-muted-foreground">Messages from the contact form and data requests. Newest first.</p>
      </div>

      <LeadsList inquiries={rows} total={total} page={page} totalPages={totalPages} status={status} source={source} search={search} training={training} trainingFilter={trainingFilter} />
    </div>
  );
}

export default function LeadsPage(props: Parameters<typeof LeadsPageContent>[0]) {
  return (
    <Suspense fallback={<LeadsSkeleton />}>
      <FreshState>
        <LeadsPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

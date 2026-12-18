import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth/dal";
import { listInquiries } from "@/lib/inquiries/service";
import { LeadsList } from "@/components/admin/leads/LeadsList";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

interface PageProps {
  searchParams: Promise<{
    status?: string;
    search?: string;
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
  const search = params.search || "";
  const page = Math.max(1, parseInt(params.page || "1", 10));
  const limit = 50;
  const offset = (page - 1) * limit;

  const { rows, total } = await listInquiries({
    status,
    search: search || undefined,
    limit,
    offset,
  });

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        <p className="mt-1 text-sm text-muted-foreground">Messages from the contact form. Newest first.</p>
      </div>

      <LeadsList inquiries={rows} total={total} page={page} totalPages={totalPages} status={status} search={search} />
    </div>
  );
}

export default function LeadsPage(props: Parameters<typeof LeadsPageContent>[0]) {
  return (
    <Suspense fallback={<PanelLoading variant="table" />}>
      <FreshState>
        <LeadsPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

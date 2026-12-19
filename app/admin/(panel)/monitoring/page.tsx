import { Suspense } from "react";

import AutoRefresh from "@/components/admin/monitoring/AutoRefresh";
import { MonitoringActions, MonitoringList } from "@/components/admin/monitoring/MonitoringList";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { listProductsWithStats, listRecentIncidents } from "@/lib/monitoring/view";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata = {
  title: "Monitoring",
};

const RECENT_INCIDENTS = 8;
// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

async function MonitoringPageContent() {
  const user = await requirePermission("monitoring:read");
  const canWrite = hasPermission(user, "monitoring:write");
  const now = clock();
  const [products, incidents, works] = await Promise.all([
    listProductsWithStats(new Date(now)),
    listRecentIncidents(RECENT_INCIDENTS),
    canWrite ? repos.projects.listForAdmin() : [],
  ]);
  // Ongoing Incidents lead the feed; each group stays newest first (sort is stable).
  const feed = [...incidents].sort((a, b) => Number(a.endedAt !== null) - Number(b.endedAt !== null));

  return (
    <div className="space-y-8">
      <AutoRefresh />
      <PageHeader
        title="Monitoring"
        description="Uptime checks for every Product. A Monitor goes down after two failed checks in a row, and emails on each change."
        actions={<MonitoringActions products={products} canWrite={canWrite} />}
      />
      <MonitoringList products={products} incidents={feed} works={works.map((work) => ({ id: work.id, title: work.title }))} canWrite={canWrite} now={now} />
    </div>
  );
}

export default function MonitoringPage() {
  return (
    <Suspense fallback={<PanelLoading variant="sections" />}>
      <FreshState>
        <MonitoringPageContent />
      </FreshState>
    </Suspense>
  );
}

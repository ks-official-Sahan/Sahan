import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { listProductsWithStats } from "@/lib/monitoring/view";
import { MonitoringActions, MonitoringList } from "@/components/admin/monitoring/MonitoringList";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata = {
  title: "Monitoring",
};

async function MonitoringPageContent() {
  const user = await requirePermission("monitoring:read");
  const [products, works] = await Promise.all([listProductsWithStats(new Date()), repos.projects.listForAdmin()]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Monitoring"
        description="Uptime checks for every Product. A Monitor goes down after two failed checks in a row, and emails on each change."
        actions={
          <MonitoringActions
            products={products}
            works={works.map((work) => ({ id: work.id, title: work.title }))}
            canWrite={hasPermission(user, "monitoring:write")}
          />
        }
      />
      <MonitoringList
        products={products}
        works={works.map((work) => ({ id: work.id, title: work.title }))}
        canWrite={hasPermission(user, "monitoring:write")}
      />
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

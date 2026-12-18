import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { listProductsWithStats } from "@/lib/monitoring/view";
import { MonitoringList } from "@/components/admin/monitoring/MonitoringList";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata = {
  title: "Monitoring",
};

async function MonitoringPageContent() {
  const user = await requirePermission("monitoring:read");
  const [products, works] = await Promise.all([listProductsWithStats(new Date()), repos.projects.listForAdmin()]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Monitoring</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Uptime checks for every Product. A Monitor goes down after two failed checks in a row, and emails on each change.
        </p>
      </div>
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
    <Suspense fallback={<PanelLoading />}>
      <MonitoringPageContent />
    </Suspense>
  );
}

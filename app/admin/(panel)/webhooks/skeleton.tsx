// Mirrors webhooks/page.tsx: header, endpoints empty box, collapsed "Add an endpoint", recent deliveries.
import { bar, box, Header, SectionHead, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function WebhooksSkeleton() {
  return (
    <SkeletonPage>
      <Header />

      <div className="space-y-4">
        <SectionHead action={false} />
        <div className={`${box} h-44`} />
        <div className={`${bar} h-5 w-36`} />
      </div>

      <div className="space-y-4">
        <SectionHead action={false} />
        <div className={`${bar} h-4 w-40`} />
      </div>
    </SkeletonPage>
  );
}

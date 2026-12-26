// Mirrors ai/providers/[id]/page.tsx and ai/providers/voyage/page.tsx: back link, header, the lock bar, then titled cards.
import { box, Fields, Header, Panel, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ProviderDetailSkeleton() {
  return (
    <SkeletonPage>
      <Header back />
      <div className={`${box} h-[4.125rem]`} />
      <Panel>
        <div className="admin-skeleton h-24 rounded-md" />
      </Panel>
      <Panel>
        <Fields count={4} />
      </Panel>
    </SkeletonPage>
  );
}

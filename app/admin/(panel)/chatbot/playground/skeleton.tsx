// Mirrors chatbot/playground/page.tsx: one question beside the settings (above them on small screens), then the two test sections.
import { bar, Fields, Header, Panel, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function PlaygroundSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="space-y-6">
        <div className="grid grid-cols-1 items-start gap-6 s1280:grid-cols-2">
          <Panel help={false}>
            <div className={`${bar} h-3.5 w-28`} />
            <div className="admin-skeleton mt-2 h-24 rounded-md" />
            <div className={`${bar} mt-6 h-12 w-24`} />
          </Panel>
          <Panel>
            <Fields count={5} />
          </Panel>
        </div>
        <Panel>
          <Fields count={1} />
        </Panel>
        <Panel>
          <div className={`${bar} h-4 w-40`} />
        </Panel>
      </div>
    </SkeletonPage>
  );
}

// Mirrors chatbot/playground/page.tsx: title, the settings beside one question, then the two lists.
import { Fields, Header, Panel, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function PlaygroundSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="grid grid-cols-1 gap-6 s1280:grid-cols-2">
        <Panel>
          <Fields count={6} />
        </Panel>
        <Panel>
          <Fields count={2} />
        </Panel>
      </div>
      <Rows count={3} />
      <Rows count={3} />
    </SkeletonPage>
  );
}

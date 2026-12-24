import { bar, box, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors chatbot/knowledge/page.tsx: header with Refresh now, Voyage card, filter bar, list of parts. */
export default function KnowledgeSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <div className={`${box} h-28`} />
      <div className={`${bar} h-9 w-full max-w-xl`} />
      <Rows count={8} />
    </SkeletonPage>
  );
}

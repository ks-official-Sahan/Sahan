import { bar, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors chatbot/knowledge/page.tsx: header, filter bar, list of parts. */
export default function KnowledgeSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${bar} h-9 w-full max-w-xl`} />
      <Rows count={8} />
    </SkeletonPage>
  );
}

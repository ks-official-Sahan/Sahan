// Mirrors chatbot/page.tsx: header, the status band, then the list of chatbot pages.
import { bar, Header, SkeletonPage, StatusBandSkeleton } from "@/components/admin/ui/Skeleton";

export default function ChatbotSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <StatusBandSkeleton />
      <div className="divide-y divide-border rounded-2xl border border-border">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="grid min-h-16 content-center gap-x-6 gap-y-2 px-5 py-3.5 s640:px-6 s768:grid-cols-[11rem_minmax(0,1fr)]">
            <div className={`${bar} h-4 w-28`} />
            <div className={`${bar} h-4 w-72 max-w-full`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}

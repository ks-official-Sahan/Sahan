// Mirrors chatbot/page.tsx: title only, then three link cards (Conversations, Training Data, Improvements) stacked on mobile.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ChatbotSkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />

      <div className="grid gap-4 s640:grid-cols-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className={`${box} space-y-3 p-6`}>
            <div className={`${bar} h-5 w-36`} />
            <div className={`${bar} h-4 w-72 max-w-full`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}

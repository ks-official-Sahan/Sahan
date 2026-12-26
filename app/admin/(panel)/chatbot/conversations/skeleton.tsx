// Mirrors chatbot/conversations/page.tsx: header, the filter pills, then the table.
// From 640px: visitor, messages, lead, date. Phones: visitor with its id and date beneath.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ConversationsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="space-y-4">
        <div className={`${bar} h-10 w-72 max-w-full`} />
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="admin-skeleton h-9" />
          {Array.from({ length: 10 }, (_, index) => (
            <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-3.5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className={`${bar} h-4 w-44 max-w-full`} />
                <div className={`${bar} h-3 w-32 max-w-full`} />
              </div>
              <div className={`${bar} hidden h-4 w-12 s640:block`} />
              <div className={`${bar} hidden h-4 w-10 s640:block`} />
              <div className={`${bar} hidden h-4 w-36 s640:block`} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}

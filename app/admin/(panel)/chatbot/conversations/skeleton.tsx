// Mirrors chatbot/conversations/page.tsx: back link, header, then the session table.
// Desktop: session, messages, lead, contact, date. Phones: session with its
// email and date line beneath, and lead captured.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ConversationsSkeleton() {
  return (
    <SkeletonPage>
      <Header back />
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-4 w-28`} />
              <div className={`${bar} h-3 w-40 s640:hidden`} />
            </div>
            <div className={`${bar} hidden h-4 w-12 s640:block`} />
            <div className={`${bar} h-4 w-10`} />
            <div className={`${bar} hidden h-4 w-40 s640:block`} />
            <div className={`${bar} hidden h-4 w-36 s640:block`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}

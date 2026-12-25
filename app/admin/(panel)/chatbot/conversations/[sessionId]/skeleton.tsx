// Mirrors conversations/[sessionId]/page.tsx: back link, header, the lead card, then the messages.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ConversationSkeleton() {
  return (
    <SkeletonPage>
      <Header back />
      <div className={`${box} space-y-3 p-6`}>
        <div className={`${bar} h-5 w-16`} />
        <div className={`${bar} h-4 w-56 max-w-full`} />
      </div>
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className={`${box} space-y-3 p-6`}>
          <div className={`${bar} h-4 w-40`} />
          <div className={`${bar} h-4 w-full`} />
          <div className={`${bar} h-4 w-3/4`} />
        </div>
      ))}
    </SkeletonPage>
  );
}

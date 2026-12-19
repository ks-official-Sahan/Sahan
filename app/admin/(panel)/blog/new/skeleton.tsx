// Mirrors the post editor (blog/new and blog/[id]): back link, title and three
// actions; then title, AI assistant, body on the left; featured image and
// publishing on the right from 1280px, stacked below. The AI assistant starts
// open on a new post and collapsed on an existing one, hence `aiOpen`.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function EditorSkeleton({ aiOpen = true }: { aiOpen?: boolean }) {
  return (
    <SkeletonPage className="space-y-6">
      <div className="space-y-3">
        <div className={`${bar} h-4 w-20`} />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-72 space-y-3">
            <div className={`${bar} h-9 w-56 max-w-full`} />
            <div className={`${bar} h-3.5 w-28`} />
          </div>
          <div className="flex flex-wrap gap-3">
            <div className={`${bar} h-12 w-28`} />
            <div className={`${bar} h-12 w-32`} />
            <div className={`${bar} h-12 w-36`} />
          </div>
        </div>
      </div>
      <div className="grid gap-6 [@media(min-width:1280px)]:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <div className={`${box} h-28`} />
          <div className={`${box} ${aiOpen ? "h-[36rem]" : "h-16"}`} />
          <div className={`${box} h-[60rem]`} />
        </div>
        <div className="space-y-6">
          <div className={`${box} h-[38rem]`} />
          <div className={`${box} h-[36rem]`} />
        </div>
      </div>
    </SkeletonPage>
  );
}

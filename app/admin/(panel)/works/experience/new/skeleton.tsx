// Mirrors the experience editor (/admin/works/experience/new and /[id]): header, then a fields card on the
// left and save / status / delete on the right from lg (stacked below on mobile). Shared with [id].
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function Field() {
  return (
    <div>
      <div className={`${bar} h-3.5 w-28`} />
      <div className="admin-skeleton mt-2 h-11 rounded-md" />
    </div>
  );
}

export default function ExperienceFormSkeleton() {
  return (
    <SkeletonPage className="w-full max-w-6xl space-y-6">
      <Header back />
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] s1280:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <div className="space-y-4 rounded-2xl border border-border p-6">
            <div className="grid grid-cols-1 gap-4 s640:grid-cols-2 lg:grid-cols-1 s1280:grid-cols-2">
              <Field />
              <Field />
              <Field />
              <Field />
              <Field />
              <Field />
            </div>
            <div className="flex items-center gap-2 pt-2">
              <div className="admin-skeleton size-5 rounded-md" />
              <div className={`${bar} h-4 w-44`} />
            </div>
            <div className={`${bar} h-4 w-20`} />
            <div className="flex gap-2">
              <div className="admin-skeleton h-20 min-w-0 flex-1 rounded-md" />
              <div className="admin-skeleton h-11 w-16 rounded-md" />
            </div>
            {[0, 1, 2].map((index) => (
              <div key={index} className="admin-skeleton h-12 rounded-md" />
            ))}
          </div>
        </div>
        <div className="space-y-6 lg:col-start-2 lg:row-start-1">
          <div className="rounded-2xl border border-border p-6">
            <div className="admin-skeleton h-12 rounded-full" />
          </div>
          <div className="space-y-3 rounded-2xl border border-border p-6">
            <div className={`${bar} h-4 w-16`} />
            <div className="flex items-center gap-2">
              <div className="admin-skeleton h-11 w-32 rounded-full" />
              <div className={`${bar} h-6 w-20`} />
            </div>
            <div className="admin-skeleton h-11 rounded-full" />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}

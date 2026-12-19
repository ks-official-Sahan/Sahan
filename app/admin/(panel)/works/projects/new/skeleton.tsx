// Mirrors the project editor (/admin/works/projects/new and /[id]): header, then fields on the left
// (details, links, extra images) and image / save / status on the right from lg. Shared with [id].
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function Field({ wide = false }: { wide?: boolean }) {
  return (
    <div className={wide ? "s640:col-span-2 s1280:col-span-2" : undefined}>
      <div className={`${bar} h-3.5 w-28`} />
      <div className="admin-skeleton mt-2 h-11 rounded-md" />
    </div>
  );
}

function LinkRow() {
  return (
    <div className="space-y-3 rounded-2xl border border-border p-4">
      <div className="grid gap-3 s640:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)]">
        <Field />
        <Field />
        <Field />
      </div>
      <div className="flex justify-end gap-2">
        <div className="admin-skeleton size-8 rounded-md" />
        <div className="admin-skeleton size-8 rounded-md" />
        <div className="admin-skeleton h-8 w-20 rounded-md" />
      </div>
    </div>
  );
}

export default function ProjectFormSkeleton() {
  return (
    <SkeletonPage className="w-full space-y-6">
      <Header back />
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] s1280:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <div className="space-y-4 rounded-2xl border border-border p-6">
            <div className="grid grid-cols-1 gap-4 s640:grid-cols-2 lg:grid-cols-1 s1280:grid-cols-2">
              <Field />
              <Field />
              <Field wide />
              <div className="s640:col-span-2 lg:col-span-1 s1280:col-span-2">
                <div className={`${bar} h-3.5 w-24`} />
                <div className="admin-skeleton mt-2 h-28 rounded-md" />
              </div>
              <Field />
              <Field />
              <Field />
              <Field />
              <Field />
              <Field />
            </div>
            <div className="flex gap-4">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className={`${bar} h-4 w-20`} />
              ))}
            </div>
            <div className="flex gap-2">
              <div className="admin-skeleton h-11 min-w-0 flex-1 rounded-md" />
              <div className="admin-skeleton h-11 w-16 rounded-md" />
            </div>
          </div>
          <div className="space-y-4 rounded-2xl border border-border p-6">
            <div className="flex items-center justify-between gap-3">
              <div className={`${bar} h-5 w-20`} />
              <div className="admin-skeleton h-9 w-24 rounded-full" />
            </div>
            {[0, 1, 2].map((index) => (
              <LinkRow key={index} />
            ))}
          </div>
          <div className={`${box} h-28`} />
        </div>
        <div className="space-y-6">
          <div className="space-y-4 rounded-2xl border border-border p-6">
            <div className={`${bar} h-4 w-28`} />
            <div className="admin-skeleton h-44 rounded-xl" />
            <Field />
            <Field />
            <Field />
          </div>
          <div className="rounded-2xl border border-border p-6">
            <div className="admin-skeleton h-12 rounded-full" />
          </div>
          <div className="space-y-3 rounded-2xl border border-border p-6">
            <div className={`${bar} h-4 w-16`} />
            <div className="admin-skeleton h-11 rounded-full" />
            <div className="admin-skeleton h-11 rounded-full" />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}

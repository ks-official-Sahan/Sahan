// Mirrors /admin/works/services/[id]: back link, group title and count, a group-name card,
// then a stack of service cards (2-column fields from s768) and an "add a service" card.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function Field() {
  return (
    <div>
      <div className={`${bar} h-3.5 w-24`} />
      <div className="admin-skeleton mt-2 h-11 rounded-md" />
    </div>
  );
}

function ServiceCard() {
  return (
    <div className="space-y-4 rounded-2xl border border-border p-6">
      <div className="flex items-center justify-between gap-2">
        <div className={`${bar} h-3.5 w-12`} />
        <div className="flex items-center gap-2">
          <div className={`${bar} h-6 w-20`} />
          <div className="admin-skeleton size-8 rounded-md" />
          <div className="admin-skeleton size-8 rounded-md" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 s768:grid-cols-2">
        <Field />
        <Field />
        <div className="s768:col-span-2">
          <div className={`${bar} h-3.5 w-24`} />
          <div className="admin-skeleton mt-2 h-24 rounded-md" />
        </div>
      </div>
      <div className="admin-skeleton h-11 rounded-md" />
      <div className="flex gap-2 border-t border-border pt-4">
        <div className="admin-skeleton h-8 w-24 rounded-md" />
        <div className="admin-skeleton h-8 w-20 rounded-md" />
      </div>
    </div>
  );
}

export default function ServiceGroupSkeleton() {
  return (
    <SkeletonPage className="w-full max-w-4xl space-y-6">
      <Header back />
      <div className={`${box} space-y-4 p-6`}>
        <div className={`${bar} h-3.5 w-16`} />
        <div className="flex flex-col gap-3 s640:flex-row">
          <div className="admin-skeleton h-11 min-w-0 flex-1 rounded-md" />
          <div className="admin-skeleton h-11 w-32 rounded-md" />
        </div>
        <div className="admin-skeleton h-9 w-28 rounded-md" />
      </div>
      <div className="space-y-4">
        <div className={`${bar} h-6 w-24`} />
        <ServiceCard />
        <ServiceCard />
        <ServiceCard />
      </div>
      <div className="space-y-4 rounded-2xl border border-border p-6">
        <div className={`${bar} h-5 w-28`} />
        <div className="grid grid-cols-1 gap-3 s768:grid-cols-2">
          <Field />
          <Field />
          <Field />
          <div className="admin-skeleton h-24 rounded-md s768:col-span-2" />
          <div className="admin-skeleton h-11 rounded-full s768:col-span-2" />
        </div>
      </div>
    </SkeletonPage>
  );
}

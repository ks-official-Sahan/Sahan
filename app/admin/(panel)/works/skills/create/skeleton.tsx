// Mirrors /admin/works/skills/create: back link, title, then one card with key (plus its helper line) and label fields and a submit button.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function Field({ hint = false }: { hint?: boolean }) {
  return (
    <div>
      <div className={`${bar} h-3.5 w-16`} />
      <div className="admin-skeleton mt-2 h-11 rounded-md" />
      {hint ? <div className={`${bar} mt-1.5 h-3 w-64 max-w-full`} /> : null}
    </div>
  );
}

export default function SkillCreateSkeleton() {
  return (
    <SkeletonPage className="w-full max-w-2xl space-y-6">
      <Header back />
      <div className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <Field hint />
        <Field />
        <div className="admin-skeleton h-11 w-40 rounded-full" />
      </div>
    </SkeletonPage>
  );
}

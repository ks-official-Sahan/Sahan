// Mirrors chatbot/training/new/page.tsx (also used by training/[id]): back link, header, 620px-wide form, submit.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function Field({ height, help = false }: { height: string; help?: boolean }) {
  return (
    <div className="space-y-2">
      <div className={`${bar} h-3.5 w-24`} />
      <div className={`admin-skeleton ${height} rounded-md`} />
      {help ? <div className={`${bar} h-3 w-36`} /> : null}
    </div>
  );
}

export default function TrainingFormSkeleton() {
  return (
    <SkeletonPage className="max-w-2xl space-y-8">
      <Header back />

      <div className="space-y-6">
        <Field height="h-11" />
        <Field height="h-24" help />
        <Field height="h-28" help />
        <Field height="h-11" help />
        <div className="flex items-center gap-3">
          <div className="admin-skeleton size-4 rounded-sm" />
          <div className={`${bar} h-4 w-16`} />
        </div>
        <div className={`${bar} h-12 w-40`} />
      </div>
    </SkeletonPage>
  );
}

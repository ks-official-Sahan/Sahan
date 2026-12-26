import { Header, SettingsSkeleton as Sections, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors ai/blog/page.tsx: the switch, the schedule and the guidance. */
export default function BlogWriterSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <Sections nav={3} sections={[0, 2, 1]} />
    </SkeletonPage>
  );
}

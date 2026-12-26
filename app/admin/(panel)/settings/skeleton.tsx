import { Header, SettingsSkeleton as Sections, SkeletonPage, StatusBandSkeleton } from "@/components/admin/ui/Skeleton";

/** Mirrors settings/page.tsx: the status band, the section list, then a card per section. */
export default function SettingsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <StatusBandSkeleton />
      <Sections nav={11} sections={[2, 0, 0]} />
    </SkeletonPage>
  );
}

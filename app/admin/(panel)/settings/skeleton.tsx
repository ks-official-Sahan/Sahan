import { Header, SettingsSkeleton as Sections, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors settings/page.tsx: the section list, then the stacked sections. */
export default function SettingsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <Sections nav={9} sections={[2, 3, 4]} />
    </SkeletonPage>
  );
}

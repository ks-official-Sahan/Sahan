import { Header, SettingsSkeleton as Sections, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors chatbot/settings/page.tsx: the switch, then behaviour, guidance and the rest. */
export default function ChatbotSettingsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <Sections nav={5} sections={[0, 5, 1]} />
    </SkeletonPage>
  );
}

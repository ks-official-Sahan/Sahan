import { HomeContainer } from "@/components/home/HomeSection";
import SkeletonBlock from "@/components/common/SkeletonBlock";

// Content-shaped placeholder for /cv: name, role line, then section blocks.
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="w-full overflow-hidden pt-[clamp(6.5rem,12vw,9rem)]">
      <HomeContainer className="max-w-[900px] xl:max-w-[900px] s1920:max-w-[900px]">
        <div className="flex flex-col gap-4">
          <SkeletonBlock className="h-12 w-[min(420px,80%)]" />
          <SkeletonBlock className="h-5 w-[min(320px,60%)]" />
          <SkeletonBlock className="mt-8 h-28 w-full" />
          <SkeletonBlock className="h-64 w-full" />
        </div>
      </HomeContainer>
    </div>
  );
}

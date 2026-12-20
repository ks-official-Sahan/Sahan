import HeroBackdrop from "@/components/home/HeroBackdrop";
import { HomeContainer, stagger } from "@/components/home/HomeSection";

/** Date the legal pages last changed in substance. A constant, so prerendering stays static. */
export const LEGAL_UPDATED = { iso: "2026-12-20", label: "20 December 2026" } as const;

/** Shared frame for /privacy, /terms, /cookies and /refunds: title, date, readable prose. */
export default function LegalPage({
  id,
  title,
  summary,
  children,
}: {
  id: string;
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <article aria-labelledby={id} className="w-full overflow-hidden font-medium">
      <HeroBackdrop>
        <div className="flex pb-[clamp(2rem,4vw,3rem)] pt-[clamp(6.5rem,12vw,9rem)]">
          <HomeContainer className="max-w-[760px] xl:max-w-[760px] s1920:max-w-[760px]">
            <h1
              id={id}
              style={stagger(0)}
              className="hero-rise text-balance text-[length:clamp(2.25rem,1.1rem+4vw,4rem)] font-semibold leading-[1.04] tracking-[-0.03em]"
            >
              {title}
            </h1>
            <p style={stagger(1)} className="hero-rise mt-5 max-w-[56ch] text-[length:clamp(1.05rem,0.95rem+0.4vw,1.25rem)] leading-relaxed opacity-75">
              {summary}
            </p>
            <p style={stagger(2)} className="hero-rise mt-4 text-sm opacity-70">
              Last updated <time dateTime={LEGAL_UPDATED.iso}>{LEGAL_UPDATED.label}</time>
            </p>
          </HomeContainer>
        </div>
      </HeroBackdrop>
      <HomeContainer className="max-w-[760px] xl:max-w-[760px] s1920:max-w-[760px]">
        <div className="post-content pb-[clamp(4rem,8vw,7rem)] text-[15px] s768:text-[17px]">{children}</div>
      </HomeContainer>
    </article>
  );
}

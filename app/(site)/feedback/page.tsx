import FeedbackCard from "@/components/feedback/FeedbackCard";
import FeedbackForm from "@/components/feedback/FeedbackForm";
import FinalCta from "@/components/home/FinalCta";
import { HomeContainer, stagger } from "@/components/home/HomeSection";
import { PageMetadata } from "@/config/site";
import { getPageContent } from "@/lib/cms/loaders";
import { getServices } from "@/lib/collections";
import { getApprovedFeedback } from "@/lib/feedback/public";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = pageMetadata("/feedback", PageMetadata.feedback);

// Plain readable text only: no Review/AggregateRating markup, which search
// engines ignore (or penalise) for reviews a business shows about itself.
export default async function FeedbackPage() {
  const [items, services, home] = await Promise.all([getApprovedFeedback(), getServices(), getPageContent("home")]);

  return (
    <div className="w-full overflow-clip font-medium">
      <section aria-labelledby="feedback-title" className="w-full">
        <>
          <div className="flex pb-[clamp(2.5rem,5vw,4rem)] pt-[clamp(6.5rem,12vw,9rem)]">
            <HomeContainer>
              <div className="flex flex-col items-start gap-6">
                <h1
                  id="feedback-title"
                  style={stagger(0)}
                  className="hero-rise max-w-[20ch] text-balance text-[length:clamp(2.25rem,1.1rem+4.6vw,5rem)] font-semibold leading-[1.04] tracking-[-0.03em]"
                >
                  Client feedback
                </h1>
                <p style={stagger(1)} className="hero-rise max-w-[52ch] text-[length:clamp(1.05rem,0.9rem+0.5vw,1.3rem)] leading-relaxed opacity-70">
                  What clients and collaborators say about working together, in their own words.
                </p>
                <div style={stagger(2)} className="hero-rise flex flex-wrap gap-3">
                  <a href="#share" className="btn btn-quiet btn-sm">
                    Share your feedback
                  </a>
                  <Link href="/works" className="btn btn-quiet btn-sm">
                    See the work
                  </Link>
                  <Link href="/about" className="btn btn-quiet btn-sm">
                    About me
                  </Link>
                </div>
              </div>
            </HomeContainer>
          </div>
        </>
      </section>

      <section aria-label="Feedback" className="w-full">
        <HomeContainer>
          {items.length > 0 ? (
            <ul className="grid grid-cols-1 gap-5 s768:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <li key={item.id} className="reveal">
                  <FeedbackCard item={item} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-[20px] border border-dashed border-bBORDERFADE p-8 text-center opacity-70">
              No feedback here yet. Be the first to share yours.
            </p>
          )}
        </HomeContainer>
      </section>

      <section id="share" aria-label="Share your feedback" className="w-full scroll-mt-24 pt-[clamp(4rem,8vw,7rem)]">
        <HomeContainer className="max-w-[760px] xl:max-w-[760px] s1920:max-w-[760px]">
          <FeedbackForm services={(services ?? []).map((group) => ({ id: String(group.id), name: group.name }))} />
        </HomeContainer>
      </section>
      <div className="pt-[clamp(4rem,8vw,7rem)]">
        <FinalCta content={home.finalCta} channels={home.channels} />
      </div>
    </div>
  );
}

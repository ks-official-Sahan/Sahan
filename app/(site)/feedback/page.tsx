import { Rating } from "@/components/feedback/FeedbackCard";
import FeedbackForm from "@/components/feedback/FeedbackForm";
import FeedbackGrid, { FeedbackEmpty } from "@/components/feedback/FeedbackGrid";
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

const STEPS = [
  { title: "Write a few lines", text: "What we built, how it went, and what changed for you." },
  { title: "It is reviewed", text: "Every entry is read before it appears. Your email is never shown." },
  { title: "It goes live", text: "You get an email when it is published on this page." },
];

// Plain readable text only: no Review/AggregateRating markup, which search
// engines ignore (or penalise) for reviews a business shows about itself.
export default async function FeedbackPage() {
  const [items, services, home] = await Promise.all([getApprovedFeedback(), getServices(), getPageContent("home")]);
  const rated = items.filter((item) => item.rating);
  const average = rated.length ? rated.reduce((sum, item) => sum + (item.rating ?? 0), 0) / rated.length : 0;

  return (
    <div className="w-full overflow-clip font-medium">
      <section aria-labelledby="feedback-title" className="w-full pb-[clamp(2.5rem,5vw,4rem)] pt-[clamp(6.5rem,12vw,9rem)]">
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
            {items.length > 0 && (
              <p style={stagger(2)} className="hero-rise flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold tabular-nums">
                  {items.length} {items.length === 1 ? "entry" : "entries"}
                </span>
                {rated.length > 0 && (
                  <>
                    <span aria-hidden="true" className="opacity-40">·</span>
                    <Rating value={Math.round(average)} />
                    <span className="tabular-nums opacity-70">
                      {average.toFixed(1)} average from {rated.length} {rated.length === 1 ? "rating" : "ratings"}
                    </span>
                  </>
                )}
              </p>
            )}
            <div style={stagger(3)} className="hero-rise flex flex-wrap gap-3">
              <a href="#share" className="btn btn-primary btn-sm">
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
      </section>

      <section aria-label="Feedback" className="w-full">
        <HomeContainer>
          {items.length > 0 ? (
            <FeedbackGrid items={items} inviteHref="#share" layout="wall" />
          ) : (
            <FeedbackEmpty
              href="#share"
              title="No feedback published yet."
              text="If we have worked together, yours can be the first entry here."
            />
          )}
        </HomeContainer>
      </section>

      <section id="share" aria-labelledby="share-steps-title" className="w-full scroll-mt-24 pt-[clamp(4rem,8vw,7rem)]">
        <HomeContainer>
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <h2 id="share-steps-title" className="text-balance text-[length:clamp(1.75rem,1.2rem+2vw,2.75rem)] font-semibold leading-[1.08] tracking-[-0.03em]">
                How it works
              </h2>
              <ol className="mt-8 flex flex-col gap-6">
                {STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-bICON_FADE text-sm font-semibold tabular-nums text-bICON">
                      {index + 1}
                    </span>
                    <span>
                      <span className="block font-semibold">{step.title}</span>
                      <span className="mt-1 block leading-relaxed opacity-70">{step.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <FeedbackForm services={(services ?? []).map((group) => ({ id: String(group.id), name: group.name }))} />
          </div>
        </HomeContainer>
      </section>

      <div className="pt-[clamp(4rem,8vw,7rem)]">
        <FinalCta content={home.finalCta} channels={home.channels} />
      </div>
    </div>
  );
}

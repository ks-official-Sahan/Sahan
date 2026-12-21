import FeedbackCard from "@/components/feedback/FeedbackCard";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SnapRow from "@/components/home/SnapRow";
import Icon from "@/components/icons/Icon";
import type { PublicFeedback } from "@/lib/data/feedback";
import Link from "next/link";

// Featured Feedback, right after the work it vouches for. The caller passes
// none when too few are Featured; the section then stays as an invitation to
// write the first ones, so the path to the form is never hidden.
const FeedbackSection = ({ items }: { items: PublicFeedback[] }) => {
  const empty = items.length === 0;
  return (
    <HomeSection id="feedback" labelledBy="feedback-title">
      <SectionHeading
        id="feedback-title"
        title={empty ? "Worked with me?" : "What clients say"}
        description={
          empty
            ? "Tell others what building together was like. A few honest lines help the next client decide."
            : "Words from the people I've built with, shared in their own words."
        }
        action={
          <Link href="/feedback" className="btn btn-quiet btn-sm arrow-nudge">
            All feedback
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />
      {empty ? (
        <div className="reveal mt-10 flex flex-col items-start gap-5 rounded-[20px] border border-dashed border-bBORDERFADE p-[clamp(1.5rem,4vw,2.5rem)] s768:flex-row s768:items-center s768:justify-between">
          <p className="max-w-[48ch] leading-relaxed opacity-70">
            Client feedback appears here once it is reviewed. Yours could be the first.
          </p>
          <Link href="/feedback#share" className="btn btn-primary arrow-nudge">
            Write feedback
            <Icon name="arrow-up-right" className="size-[18px]" />
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-10">
            <SnapRow label="Client feedback" gridClassName="s768:grid-cols-2 s768:gap-5 lg:grid-cols-3">
              {items.map((item) => (
                <FeedbackCard key={item.id} item={item} />
              ))}
            </SnapRow>
          </div>
          <p className="mt-6 text-sm opacity-70">
            Worked with me?{" "}
            <Link href="/feedback#share" className="font-semibold underline underline-offset-4 hover:opacity-100">
              Share your feedback
            </Link>
          </p>
        </>
      )}
    </HomeSection>
  );
};

export default FeedbackSection;

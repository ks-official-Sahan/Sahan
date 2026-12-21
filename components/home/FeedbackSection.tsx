import FeedbackGrid, { FeedbackEmpty } from "@/components/feedback/FeedbackGrid";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import Icon from "@/components/icons/Icon";
import type { PublicFeedback } from "@/lib/data/feedback";
import Link from "next/link";

const SHARE = "/feedback#share";

// Featured Feedback on home, works and about. It never hides: with none
// Featured it is an invitation to write the first, and with one or two the
// invitation fills the rest of the row (FeedbackGrid).
const FeedbackSection = ({ items }: { items: PublicFeedback[] }) => {
  const empty = items.length === 0;
  return (
    <HomeSection id="feedback" labelledBy="feedback-title">
      <SectionHeading
        id="feedback-title"
        title={empty ? "Client feedback" : "What clients say"}
        description={
          empty
            ? "Reviews from the people I've built with will appear here."
            : "Words from the people I've built with, shared in their own words."
        }
        action={
          <Link href="/feedback" className="btn btn-quiet btn-sm arrow-nudge">
            All feedback
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />
      <div className="mt-10">
        {empty ? (
          <FeedbackEmpty
            href={SHARE}
            title="Worked with me? Be the first to say how it went."
            text="A few honest lines about what we built and what changed for you help the next client decide."
          />
        ) : (
          <FeedbackGrid items={items} inviteHref={SHARE} layout="row" />
        )}
      </div>
      {items.length > 2 && (
        <p className="mt-6 text-sm opacity-70">
          Worked with me?{" "}
          <Link href={SHARE} className="font-semibold underline underline-offset-4 hover:opacity-100">
            Share your feedback
          </Link>
        </p>
      )}
    </HomeSection>
  );
};

export default FeedbackSection;

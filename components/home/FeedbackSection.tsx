import FeedbackCard from "@/components/feedback/FeedbackCard";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import SnapRow from "@/components/home/SnapRow";
import Icon from "@/components/icons/Icon";
import type { PublicFeedback } from "@/lib/data/feedback";
import Link from "next/link";

// Featured Feedback, right after the work it vouches for. The caller passes
// none when too few are Featured, and the section then renders nothing.
const FeedbackSection = ({ items }: { items: PublicFeedback[] }) => {
  if (items.length === 0) return null;
  return (
    <HomeSection id="feedback" labelledBy="feedback-title">
      <SectionHeading
        id="feedback-title"
        title="What clients say"
        description="Words from the people I've built with, shared in their own words."
        action={
          <Link href="/feedback" className="btn btn-quiet btn-sm arrow-nudge">
            All feedback
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />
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
    </HomeSection>
  );
};

export default FeedbackSection;

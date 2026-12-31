import FeedbackGrid, { FeedbackEmpty } from "@/components/feedback/FeedbackGrid";
import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import Icon from "@/components/icons/Icon";
import type { PageContent } from "@/lib/cms/registry";
import type { PublicFeedback } from "@/lib/data/feedback";
import Link from "next/link";

const SHARE = "/feedback#share";

/** The part of the Feedback page's content this section shows. */
export type FeedbackText = Pick<PageContent<"feedback">, "block" | "list">;

// Featured Feedback on home, works and about. It does not hide by itself (each
// page's visibility section can hide it): with none Featured it is an invitation to write the first, and with one or two the
// invitation fills the rest of the row (FeedbackGrid).
const FeedbackSection = ({ items, content: { block, list } }: { items: PublicFeedback[]; content: FeedbackText }) => {
  const empty = items.length === 0;
  return (
    <HomeSection id="feedback" labelledBy="feedback-title">
      <SectionHeading
        id="feedback-title"
        title={empty ? block.emptyHeading : block.title}
        description={empty ? block.emptyDescription : block.description}
        action={
          <Link href="/feedback" className="btn btn-quiet btn-sm arrow-nudge">
            {block.allLabel}
            <Icon name="arrow-up-right" className="size-4" />
          </Link>
        }
      />
      <div className="mt-10">
        {empty ? (
          <FeedbackEmpty
            href={SHARE}
            title={block.emptyTitle}
            text={block.emptyText}
            content={list}
          />
        ) : (
          <FeedbackGrid items={items} content={list} inviteHref={SHARE} layout="row" />
        )}
      </div>
      {items.length > 2 && (
        <p className="mt-6 text-sm opacity-70">
          {block.moreText}{" "}
          <Link href={SHARE} className="font-semibold underline underline-offset-4 hover:opacity-100">
            {block.moreLabel}
          </Link>
        </p>
      )}
    </HomeSection>
  );
};

export default FeedbackSection;

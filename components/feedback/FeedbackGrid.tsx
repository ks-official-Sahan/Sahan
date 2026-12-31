import FeedbackCard from "@/components/feedback/FeedbackCard";
import SnapRow from "@/components/home/SnapRow";
import Icon from "@/components/icons/Icon";
import type { PageContent } from "@/lib/cms/registry";
import type { PublicFeedback } from "@/lib/data/feedback";
import { cn } from "@/lib/utils";
import Link from "next/link";

// One layout rule for every place Feedback is listed, so a section with one or
// two entries never leaves a lone card in a three-column grid: below three,
// the invitation to write fills the remaining cell.

type InviteText = PageContent<"feedback">["list"];

const WriteLink = ({ href, label }: { href: string; label: string }) => (
  <Link href={href} className="btn btn-primary arrow-nudge">
    {label}
    <Icon name="arrow-up-right" className="size-[18px]" />
  </Link>
);

/** A grid cell asking the visitor to add theirs, beside one or two cards. */
export const FeedbackInvite = ({ href, content, className }: { href: string; content: InviteText; className?: string }) => (
  <div
    className={cn(
      "flex h-full flex-col items-start justify-between gap-6 rounded-[20px] border border-dashed border-bBORDERFADE bg-bCARD/40 p-6 s640:p-7",
      className
    )}
  >
    <div>
      <p className="text-lg font-semibold">{content.inviteTitle}</p>
      <p className="mt-2 max-w-[40ch] leading-relaxed opacity-70">{content.inviteText}</p>
    </div>
    <WriteLink href={href} label={content.writeLabel} />
  </div>
);

/** A placeholder card's outline: shows what a published entry will look like. */
const GhostCard = ({ className }: { className?: string }) => (
  <div aria-hidden="true" className={cn("flex flex-col gap-4 rounded-[20px] border border-bBORDERFADE bg-bCARD p-6", className)}>
    <span className="flex gap-1">
      {[0, 1, 2, 3, 4].map((star) => (
        <svg key={star} viewBox="0 0 20 20" className="size-4 text-bICON opacity-40" fill="currentColor">
          <path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z" />
        </svg>
      ))}
    </span>
    <span className="flex flex-col gap-2">
      <span className="h-2.5 w-full rounded-full bg-bBORDERFADE" />
      <span className="h-2.5 w-11/12 rounded-full bg-bBORDERFADE" />
      <span className="h-2.5 w-3/5 rounded-full bg-bBORDERFADE" />
    </span>
    <span className="flex items-center gap-3 border-t border-bBORDERFADE pt-4">
      <span className="size-10 rounded-full bg-bICON_FADE" />
      <span className="flex flex-col gap-1.5">
        <span className="h-2.5 w-24 rounded-full bg-bBORDERFADE" />
        <span className="h-2 w-16 rounded-full bg-bBORDERFADE opacity-70" />
      </span>
    </span>
  </div>
);

/** Nothing published yet: the call to write, beside a preview of where it will show. */
export const FeedbackEmpty = ({ href, title, text, content }: { href: string; title: string; text: string; content: InviteText }) => (
  <div className="reveal grid grid-cols-1 items-center gap-8 overflow-hidden rounded-[24px] border border-bBORDERFADE bg-bCARD/40 p-[clamp(1.5rem,4vw,2.75rem)] s768:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14">
    <div className="flex flex-col items-start gap-5">
      <p className="text-[length:clamp(1.25rem,1.05rem+0.8vw,1.6rem)] font-semibold leading-snug tracking-[-0.02em]">{title}</p>
      <p className="max-w-[46ch] leading-relaxed opacity-70">{text}</p>
      <WriteLink href={href} label={content.writeLabel} />
      <p className="text-sm opacity-75">{content.reviewNote}</p>
    </div>
    {/* Two offset outlines; the back one only from tablet up, where there is room. */}
    <div className="relative hidden s480:block">
      <GhostCard className="absolute inset-x-6 -top-3 hidden rotate-[2.5deg] opacity-50 s768:flex" />
      <GhostCard className="relative -rotate-1" />
    </div>
  </div>
);

interface FeedbackGridProps {
  items: PublicFeedback[];
  content: InviteText;
  /** Where "Write feedback" goes: the form's anchor. */
  inviteHref: string;
  /** "row": a swipe row on phones (sections). "wall": balanced columns (the Feedback page). */
  layout: "row" | "wall";
}

const FeedbackGrid = ({ items, content, inviteHref, layout }: FeedbackGridProps) => {
  const count = items.length;

  if (count <= 2) {
    return (
      <div className={cn("grid grid-cols-1 gap-5", count === 1 ? "s768:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" : "s768:grid-cols-2 lg:grid-cols-3")}>
        {items.map((item) => (
          <FeedbackCard key={item.id} item={item} large={count === 1} className="reveal" />
        ))}
        <FeedbackInvite
          href={inviteHref}
          content={content}
          className={cn("reveal", count === 2 && "s768:col-span-2 s768:flex-row s768:items-center lg:col-span-1 lg:flex-col lg:items-start")}
        />
      </div>
    );
  }

  if (layout === "row") {
    return (
      // Four sit as two rows of two rather than three and an orphan.
      <SnapRow label="Client feedback" gridClassName={cn("s768:grid-cols-2 s768:gap-5", count !== 4 && "lg:grid-cols-3")}>
        {items.map((item) => (
          <FeedbackCard key={item.id} item={item} />
        ))}
      </SnapRow>
    );
  }

  // Entries differ in length, so columns pack them without the gaps a row grid leaves.
  return (
    <ul className={cn("columns-1 gap-5 s768:columns-2", count !== 4 && "lg:columns-3")}>
      {items.map((item) => (
        <li key={item.id} className="reveal mb-5 break-inside-avoid">
          <FeedbackCard item={item} />
        </li>
      ))}
    </ul>
  );
};

export default FeedbackGrid;

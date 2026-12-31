import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";

import FeedbackForm from "@/components/feedback/FeedbackForm";
import { HomeContainer, stagger } from "@/components/home/HomeSection";

const titleClass = "max-w-[20ch] text-balance text-[length:clamp(2rem,1.1rem+3.4vw,3.75rem)] font-semibold leading-[1.06] tracking-[-0.03em] [overflow-wrap:anywhere]";

const Shell = ({ children }: { children: ReactNode }) => (
  <div className="w-full overflow-clip pb-[clamp(4rem,8vw,7rem)] pt-[clamp(6.5rem,12vw,9rem)] font-medium">
    <HomeContainer>{children}</HomeContainer>
  </div>
);

interface FeedbackInviteViewProps {
  invite: NonNullable<ComponentProps<typeof FeedbackForm>["invite"]>;
  note: string | null;
  form: ComponentProps<typeof FeedbackForm>["content"];
  services: ComponentProps<typeof FeedbackForm>["services"];
}

/** An Open Feedback invite: a greeting, the owner's note and the form. */
export default function FeedbackInviteView({ invite, note, form, services }: FeedbackInviteViewProps) {
  return (
    <Shell>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div className="flex flex-col items-start gap-6 lg:sticky lg:top-28 lg:self-start">
          <h1 style={stagger(0)} className={`hero-rise ${titleClass}`}>
            Hi {invite.name}, how was it working together?
          </h1>
          {note ? (
            <blockquote style={stagger(1)} className="hero-rise max-w-[52ch] whitespace-pre-line rounded-[20px] border border-bBORDERFADE bg-bCARD p-5 leading-relaxed [overflow-wrap:anywhere]">
              {note}
            </blockquote>
          ) : null}
          <p style={stagger(2)} className="hero-rise max-w-[52ch] leading-relaxed opacity-70">
            This link is only for you and works once. I read your feedback before anything appears on the site.
          </p>
        </div>
        <div style={stagger(3)} className="hero-rise">
          <FeedbackForm content={form} services={services} invite={invite} />
        </div>
      </div>
    </Shell>
  );
}

/** Used, or no longer open. Expired and Revoked read the same, so nobody learns their link was withdrawn. */
export function FeedbackInviteEnded({ used }: { used: boolean }) {
  return (
    <Shell>
      <div className="flex flex-col items-start gap-6">
        <h1 style={stagger(0)} className={`hero-rise ${titleClass}`}>
          {used ? "Thanks, your feedback was received." : "This link no longer works."}
        </h1>
        <p style={stagger(1)} className="hero-rise max-w-[52ch] leading-relaxed opacity-70">
          {used
            ? "Each link works once, and this one has done its job. You will get an email when your feedback is on the site."
            : "It may have expired or been replaced by a newer one. You can still share your feedback on the Feedback page."}
        </p>
        <div style={stagger(2)} className="hero-rise">
          <Link href={used ? "/works" : "/feedback#share"} className="btn btn-primary btn-sm">
            {used ? "See my work" : "Share your feedback"}
          </Link>
        </div>
      </div>
    </Shell>
  );
}

export function FeedbackInviteSkeleton() {
  const block = "animate-pulse rounded-[20px] bg-bCARD motion-reduce:animate-none";
  return (
    <Shell>
      <div role="status" className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <span className="sr-only">Opening your link</span>
        <div className={`${block} h-40`} />
        <div className={`${block} h-[46rem]`} />
      </div>
    </Shell>
  );
}

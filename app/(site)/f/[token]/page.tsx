import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import FeedbackInviteView, { FeedbackInviteEnded, FeedbackInviteSkeleton } from "@/components/pages/FeedbackInviteView";
import { getPageContent } from "@/lib/cms/loaders";
import { getServices } from "@/lib/collections";
import { findInvite } from "@/lib/feedback/invites";

// The same for every invite: a link preview must not show who it is for.
export const metadata: Metadata = {
  title: "Share your feedback",
  description: "A personal link to say how it was working together.",
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

// The site layout reads the path, and an invite's path is only known when it is opened.
export const instant = false;

interface PageProps {
  params: Promise<{ token: string }>;
}

// Opening the page changes nothing: link previews and mail scanners open links too.
async function Invite({ params }: PageProps) {
  const { token } = await params;
  const [found, content, services] = await Promise.all([findInvite(token), getPageContent("feedback"), getServices()]);
  // The proxy already answered 404 for a token this site never signed.
  if (!found) notFound();
  if (found.status !== "OPEN") return <FeedbackInviteEnded used={found.status === "USED"} />;
  const { name, email, note, serviceGroupId } = found.invite;
  return (
    <FeedbackInviteView
      invite={{ token, name, email, serviceGroupId }}
      note={note}
      form={content.form}
      services={(services ?? []).map((group) => ({ id: String(group.id), name: group.name }))}
    />
  );
}

export default function FeedbackInvitePage(props: PageProps) {
  return (
    <Suspense fallback={<FeedbackInviteSkeleton />}>
      <Invite {...props} />
    </Suspense>
  );
}

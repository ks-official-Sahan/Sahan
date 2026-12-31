import Link from "next/link";
import { Suspense } from "react";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { trainingIds } from "@/lib/chatbot/knowledge/tags";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { repos } from "@/lib/data";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants } from "@/components/admin/ui/styles";
import FreshState from "@/components/admin/ui/FreshState";
import FeedbackSkeleton from "./skeleton";
import FeedbackList from "@/components/admin/feedback/FeedbackList";
import FeaturedOrder from "@/components/admin/feedback/FeaturedOrder";
import { FEEDBACK_PAGE_SIZE, parseFeedbackListParams, statusForTab } from "@/components/admin/feedback/params";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const metadata = {
  title: "Feedback",
};

async function FeedbackPageContent({ searchParams }: PageProps) {
  const user = await requirePermission("feedback:read");
  const canModerate = hasPermission(user, "feedback:approve");
  const params = parseFeedbackListParams(await searchParams);

  const training = await trainingFor("feedback");
  const [{ rows, total }, counts, featured, groups] = await Promise.all([
    repos.feedback.list({
      status: statusForTab(params.tab),
      search: params.q || undefined,
      serviceGroupId: params.service || undefined,
      featuredOnly: params.featured || undefined,
      ids: trainingIds(training, params.training),
      sort: params.sort,
      take: FEEDBACK_PAGE_SIZE,
      skip: (params.page - 1) * FEEDBACK_PAGE_SIZE,
    }),
    repos.feedback.counts(),
    canModerate ? repos.feedback.listFeatured() : Promise.resolve([]),
    repos.serviceGroups.listForAdmin(),
  ]);

  const countByTab = { ...counts, all: counts.PENDING + counts.APPROVED + counts.REJECTED };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Feedback"
        description="Words clients write about working with you. Approve what may go on the site, reject what may not, and order the Featured ones."
        actions={
          canModerate ? (
            <Link href="/admin/feedback/invites" className={buttonVariants.smallPrimary}>
              Invites
            </Link>
          ) : null
        }
      />

      {canModerate && featured.length > 0 ? <FeaturedOrder rows={featured} /> : null}

      <FeedbackList
        rows={rows}
        total={total}
        page={params.page}
        pageSize={FEEDBACK_PAGE_SIZE}
        tab={params.tab}
        q={params.q}
        sort={params.sort}
        service={params.service}
        featured={params.featured}
        counts={countByTab}
        services={groups.map((group) => ({ id: group.id, name: group.name }))}
        canModerate={canModerate}
        training={training}
        trainingFilter={params.training}
        canTrain={hasPermission(user, "manageChatbotTraining")}
      />
    </div>
  );
}

export default function FeedbackPage(props: PageProps) {
  return (
    <Suspense fallback={<FeedbackSkeleton />}>
      <FreshState>
        <FeedbackPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}

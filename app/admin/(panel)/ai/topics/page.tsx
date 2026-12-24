import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import TopicsPanel from "@/components/admin/blog/topics/TopicsPanel";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { listSources } from "@/lib/blog/sources/core";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { topicViews } from "@/lib/blog/topics/view";
import { repos } from "@/lib/data";
import { getSetting } from "@/lib/settings/service";

import TopicsSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Topics" };

async function TopicsContent() {
  const user = await requirePermission("generateAI");
  if (!hasPermission(user, "editBlog")) notFound();

  const [topics, runtime, { length, tone }] = await Promise.all([repos.blogTopics.list(), loadAiRuntime("blog"), getSetting("blog.queue")]);
  // Only for the names of sources already attached; the picker loads its own list.
  const options = topics.some((topic) => topic.sources.length) ? (await listSources(user, realSourceDeps())).options : [];

  return (
    <div className="space-y-8">
      <PageHeader title="Topics" description="Subjects waiting to be written, in order. A topic becomes a draft for you to review: nothing here publishes a post." />
      <TopicsPanel topics={topicViews(topics, options)} available={blogAvailable(runtime)} defaults={{ length, tone }} />
    </div>
  );
}

export default function AiTopicsPage() {
  return (
    <Suspense fallback={<TopicsSkeleton />}>
      <FreshState>
        <TopicsContent />
      </FreshState>
    </Suspense>
  );
}

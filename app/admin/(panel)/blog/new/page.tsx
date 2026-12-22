import { acceptsImages } from "@sahan-sac/ai-core/models";
import { blogAvailable, blogImagesAvailable } from "@/lib/ai/availability";
import { loadAiRuntime, loadModelChoices } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { createPostAction } from "@/lib/actions/blog";
import { repos } from "@/lib/data";
import { SiteMetadata } from "@/config/site";

import BlogEditorForm from "@/components/admin/blog/BlogEditorForm";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import EditorSkeleton from "./skeleton";

export const metadata = { title: "New post" };

async function loadTaxonomy() {
  const [topics, tagLists] = await Promise.all([repos.posts.topics(), repos.posts.tagLists(200)]);
  return {
    topics: topics.filter(Boolean),
    tags: [...new Set(tagLists.flat())].sort(),
  };
}

async function NewBlogPostPageContent() {
  const user = await requirePermission("editBlog");
  const { topics, tags } = await loadTaxonomy();
  const siteUrl = new URL(SiteMetadata.siteUrl).host;
  const runtime = await loadAiRuntime("blog");
  const canUseAi = hasPermission(user, "generateAI") && blogAvailable(runtime);
  const modelChoices = canUseAi ? await loadModelChoices("blog") : [];

  return (
    <div>
      <BlogEditorForm
        action={createPostAction}
        canUseAi={canUseAi}
        modelChoices={modelChoices}
        canGenerateImages={canUseAi && blogImagesAvailable(runtime)}
        canDescribeImages={canUseAi && runtime.providers.some(acceptsImages)}
        canPublish={hasPermission(user, "publishBlog")}
        existingTopics={topics}
        existingTags={tags}
        siteUrl={siteUrl}
      />
    </div>
  );
}

export default async function NewBlogPostPage() {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <FreshState>
        <NewBlogPostPageContent />
      </FreshState>
    </Suspense>
  );
}

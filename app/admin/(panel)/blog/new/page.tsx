import { blogAiEnabled, blogAiImagesEnabled } from "@/lib/ai/availability";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { createPostAction } from "@/lib/actions/blog";
import { repos } from "@/lib/data";
import { SiteMetadata } from "@/config/site";

import BlogEditorForm from "@/components/admin/blog/BlogEditorForm";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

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
  const canUseAi = hasPermission(user, "generateAI") && blogAiEnabled();

  return (
    <div>
      <BlogEditorForm
        action={createPostAction}
        canUseAi={canUseAi}
        canGenerateImages={canUseAi && blogAiImagesEnabled()}
        canPublish={hasPermission(user, "publishBlog")}
        existingTopics={topics}
        existingTags={tags}
        siteUrl={siteUrl}
      />
    </div>
  );
}

export default function NewBlogPostPage() {
  return (
    <Suspense fallback={<PanelLoading variant="editor" />}>
      <FreshState>
        <NewBlogPostPageContent />
      </FreshState>
    </Suspense>
  );
}

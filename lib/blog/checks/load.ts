import "server-only";

import type { CheckResult } from "@sahan-sac/blog-kit/checks";

import { Site } from "@/config/site";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { runHttpCheck } from "@/lib/monitoring/runners";
import { siteOrigins, siteUrl } from "@/lib/site-url";
import { isInternalHost } from "@/lib/webhooks/url-guard";

import { toCheckablePost, type PostFields, type SavedPostFields } from "./extract";
import { privateMentionFindings } from "./private-mentions";
import { runPostCheck } from "./run";

const LINK_TIMEOUT_MS = 5_000;
// shortcut: compares with the newest 200 public posts, move to a text search when the blog outgrows that.
const EARLIER_POSTS = 200;

/** The saved post, which is what Publish and Schedule act on. Null when it is gone. */
export async function savedPostFields(id: string): Promise<SavedPostFields | null> {
  const post = await repos.posts.find(id);
  return (
    post && {
      id: post.id,
      slug: post.slug,
      category: post.topic,
      tags: post.tags,
      title: post.title,
      excerpt: post.excerpt ?? "",
      content: post.content,
      coverMediaId: post.coverMediaId ?? "",
      coverAlt: post.coverAlt ?? "",
      seoTitle: post.seoTitle ?? "",
      seoDescription: post.seoDescription ?? "",
    }
  );
}

export async function checkBeforePublishing(fields: PostFields | SavedPostFields): Promise<CheckResult> {
  // Only the saved session says which sources were used. A post not saved yet has none.
  const saved = "id" in fields ? fields : null;
  const privateMentions = saved
    ? privateMentionFindings(
        saved,
        async () => (await repos.writing.findByPost(saved.id))?.sources ?? [],
        realSourceDeps(),
        // The name only: a message can quote a source.
        (error) => log.error("private source check failed", { error: error instanceof Error ? error.name : "unknown" }),
      )
    : [];
  const [origin, posts] = await Promise.all([siteUrl(), repos.posts.listPublishedPage(EARLIER_POSTS)]);
  const { findings } = await runPostCheck(toCheckablePost(fields), {
    rules: {
      siteOrigins: [origin, ...siteOrigins()],
      ownEmails: [Site.email],
      ownPhones: [Site.phone],
      isPrivateHost: isInternalHost,
      earlier: posts
        .filter((post) => post.id !== saved?.id)
        .map((post) => ({ title: post.title, text: post.autoExcerpt, url: `/updates/${post.slug}` })),
    },
    fetchLink: (url) => runHttpCheck({ url }, { timeoutMs: LINK_TIMEOUT_MS }),
  });
  return { findings: [...(await privateMentions), ...findings] };
}

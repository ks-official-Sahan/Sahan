import "server-only";

import type { CheckResult } from "@sahan-sac/blog-kit/checks";

import { Site } from "@/config/site";
import { repos } from "@/lib/data";
import { runHttpCheck } from "@/lib/monitoring/runners";
import { siteOrigins, siteUrl } from "@/lib/site-url";
import { isInternalHost } from "@/lib/webhooks/url-guard";

import { toCheckablePost, type PostFields } from "./extract";
import { runPostCheck } from "./run";

const LINK_TIMEOUT_MS = 5_000;
// shortcut: compares with the newest 200 public posts, move to a text search when the blog outgrows that.
const EARLIER_POSTS = 200;

/** The saved post, which is what Publish and Schedule act on. Null when it is gone. */
export async function savedPostFields(id: string): Promise<PostFields | null> {
  const post = await repos.posts.find(id);
  return (
    post && {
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

export async function checkBeforePublishing(fields: PostFields, postId?: string): Promise<CheckResult> {
  const [origin, posts] = await Promise.all([siteUrl(), repos.posts.listPublishedPage(EARLIER_POSTS)]);
  return runPostCheck(toCheckablePost(fields), {
    rules: {
      siteOrigins: [origin, ...siteOrigins()],
      ownEmails: [Site.email],
      ownPhones: [Site.phone],
      isPrivateHost: isInternalHost,
      earlier: posts
        .filter((post) => post.id !== postId)
        .map((post) => ({ title: post.title, text: post.autoExcerpt, url: `/updates/${post.slug}` })),
    },
    fetchLink: (url) => runHttpCheck({ url }, { timeoutMs: LINK_TIMEOUT_MS }),
  });
}

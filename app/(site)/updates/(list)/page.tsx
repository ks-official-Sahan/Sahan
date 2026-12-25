import FinalCta from "@/components/home/FinalCta";
import UpdatesPageView from "@/components/pages/UpdatesPageView";
import { getPageContent } from "@/lib/cms/loaders";
import { encodePublicPostCursor, getPublicPostPage } from "@/lib/blog/queries";
import React from "react";

// /updates: a post published by hand shows at once and a scheduled one within
// 30 minutes, because both invalidate the blog list (lib/cache/invalidate.ts).

const Updates = async () => {
  const [updates, home, postPage] = await Promise.all([
    getPageContent("updates"),
    getPageContent("home"),
    getPublicPostPage(20),
  ]);

  const finalCta = (
    <FinalCta key="final-cta" content={home.finalCta} channels={home.channels} />
  );

  const listPosts = postPage.items.map((post) => ({
    id: post.id,
    slug: post.slug,
    title: post.title,
    date: post.date,
    excerpt: post.excerpt,
    topic: post.topic,
    tags: post.tags,
  }));

  const nextCursor = postPage.nextCursor ? encodePublicPostCursor(postPage.nextCursor) : null;
  return <UpdatesPageView content={updates} posts={listPosts} nextCursor={nextCursor} finalCta={finalCta} />;
};

export default Updates;

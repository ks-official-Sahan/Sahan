import "server-only";

import { trainingIds } from "@/lib/chatbot/knowledge/tags";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { repos } from "@/lib/data";

import { ADMIN_POSTS_PAGE_SIZE, type AdminPostListParams, type AdminPostPage } from "./admin-list-params";

/**
 * One page of the admin blog list: the single implementation behind both the
 * server render (prefetched into React Query) and /api/admin/blog (the client
 * refetch), so the two can never disagree. Never selects a post body, so a
 * page stays small however long the posts are; rows and total run together.
 */
export async function listAdminPosts(params: AdminPostListParams): Promise<AdminPostPage> {
  const training = await trainingFor("post");
  const { rows, total } = await repos.posts.adminPage({
    q: params.q || undefined,
    status: params.status !== "all" ? params.status : undefined,
    ids: trainingIds(training, params.training),
    fromQueue: params.from === "queue",
    skip: (params.page - 1) * ADMIN_POSTS_PAGE_SIZE,
    take: ADMIN_POSTS_PAGE_SIZE,
  });

  return {
    posts: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      topic: row.topic,
      status: row.status,
      fromQueue: row.fromQueue,
      publishAt: row.publishAt?.toISOString() ?? null,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
      training: training[row.id],
    })),
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / ADMIN_POSTS_PAGE_SIZE)),
  };
}

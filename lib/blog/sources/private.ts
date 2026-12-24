import "server-only";

import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";

import { auditMany } from "@/lib/admin/audit";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { repos } from "@/lib/data";

import { aiForSources, type PrivateSourceDeps } from "./private-steps";
import { realSourceDeps } from "./readers";

export * from "./private-steps";

const aiEnv = async () => (await readCredentialedEnv()).env;

/**
 * `ai` for a tool that sends text of a saved post: a post written from a private
 * source may hold what that source said, so its text goes only to Providers that
 * do not train. Null when none is left; answer with NO_PRIVATE_PROVIDER.
 */
export async function aiForPost(postId: string | null | undefined, ai: BlogAiDeps): Promise<BlogAiDeps | null> {
  const session = postId ? await repos.writing.findByPost(postId) : null;
  return aiForSources(session?.sources ?? [], ai, { aiEnv });
}

/** Private Post sources over this app's own data. */
export const realPrivateSourceDeps = (): PrivateSourceDeps => ({
  ...realSourceDeps(),
  aiEnv,
  // The kind and id only: no name, no text.
  auditUse: (uses, actor, sessionId) =>
    auditMany(
      uses.map(({ kind, id }) => ({
        action: "blog.privateSource.use",
        actor: { id: actor.id, email: actor.email, role: actor.role },
        entityType: kind,
        entityId: id,
        ...(sessionId ? { meta: { writingSessionId: sessionId } } : {}),
      })),
    ),
});

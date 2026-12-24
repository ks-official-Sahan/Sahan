import "server-only";

import { auditMany } from "@/lib/admin/audit";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";

import type { PrivateSourceDeps } from "./private-steps";
import { realSourceDeps } from "./readers";

export * from "./private-steps";

/** Private Post sources over this app's own data. */
export const realPrivateSourceDeps = (): PrivateSourceDeps => ({
  ...realSourceDeps(),
  aiEnv: async () => (await readCredentialedEnv()).env,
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

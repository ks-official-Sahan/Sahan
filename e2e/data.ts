// Names the e2e fixtures create and the specs look for. Not secrets: the
// password comes from E2E_PASSWORD and the unlock secret from the environment.
export const E2E_USERS = {
  // SUPER_ADMIN must hold a strong factor (lib/auth/kit-config.ts strongMfaRoles),
  // so the fixtures give it an authenticator app sealed from E2E_TOTP_SECRET.
  owner: { email: "owner@e2e.test", name: "E2E Owner", role: "SUPER_ADMIN" },
  editor: { email: "editor@e2e.test", name: "E2E Editor", role: "EDITOR" },
  manager: { email: "manager@e2e.test", name: "E2E Manager", role: "MANAGER" },
  // DEVELOPER holds the permissions no other role can (clear cache, chatbot
  // training); it shares the owner's authenticator secret.
  developer: { email: "developer@e2e.test", name: "E2E Developer", role: "DEVELOPER" },
} as const;

export const E2E_POSTS = {
  published: {
    slug: "e2e-published-post",
    title: "E2E published post",
    body: "This post is public, so the site and the content API list it. ".repeat(30),
    status: "PUBLISHED",
  },
  draft: {
    slug: "e2e-draft-post",
    title: "E2E draft post",
    body: "This draft must never be visible to the public.",
    status: "DRAFT",
  },
} as const;

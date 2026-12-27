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

// One row per admin list that is otherwise empty on a fresh database, so the
// detail pages (/admin/emails/[id], /admin/media/[id], /admin/leads/[id],
// /admin/chatbot/training/[id]) always have something to open. Fixed ids, upserted;
// lowercase alphanumerics only, like the cuids the detail pages accept.
export const E2E_ROWS = {
  email: { id: "e2eemaildelivery", subject: "E2E delivery", recipient: "someone@e2e.test" },
  media: { id: "e2emediaasset", title: "E2E media asset", url: "/works/ceylonmoss.webp" },
  /** On an account, so it can be selected for a move. */
  storedMedia: { id: "e2estoredmedia", title: "E2E stored file" },
  lead: { id: "e2elead", name: "E2E Fixture Lead", email: "lead@e2e.test" },
  training: { id: "e2etrainingentry", question: "E2E fixture question?" },
  conversation: { sessionId: "e2econversation" },
  draft: { id: "e2edraftanswer", question: "E2E fixture draft question?" },
  // Disabled, with a plain-http target: the cron never checks it and it has no live preview.
  // Saved but never tested, so they take no files and the server keeps its environment accounts.
  mediaAccounts: [
    { id: "e2e-account-one", name: "E2E account one" },
    { id: "e2e-account-two", name: "E2E account two" },
  ],
  // Paused, so nothing works on it: one file failed, one can be put back.
  mediaMove: { id: "e2emediamove", failed: "E2E failed file", reason: "E2E reason", moved: "E2E moved file" },
  product: { id: "e2eproduct", name: "E2E Fixture Product", slug: "e2e-fixture-product", monitorId: "e2emonitor", monitorName: "E2E fixture monitor" },
} as const;

// End-to-end fixtures: test accounts and posts the specs rely on.
// Run after `pnpm db:migrate` and `pnpm db:seed` (which creates the roles), and
// before `pnpm build` (the build prerenders the sitemap and post pages):
//   pnpm e2e:fixtures
// Idempotent. Refuses any database schema but `sahan_test`, so it can never
// write test accounts into the real site.
import { sealFactorSecret } from "../packages/auth-kit/src/mfa/sealed";
import { sealSecretSet } from "../packages/ai-core/src/seal";
import { sealSecretSet as sealMediaSecrets } from "../packages/media-kit/src/seal";
import { hashPassword } from "../lib/auth/password";
import { autoExcerptOf } from "../lib/blog/excerpt";
import { db } from "../lib/db/prisma";
import { schemaFromUrl } from "../lib/db/url";

import { E2E_POSTS, E2E_ROWS, E2E_USERS } from "./data";

async function main() {
  const schema = schemaFromUrl(process.env.DATABASE_URL);
  if (schema !== "sahan_test") throw new Error(`e2e fixtures only run against the sahan_test schema, not "${schema}"`);
  const password = process.env.E2E_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set E2E_PASSWORD (12+ characters) for the test accounts");

  const totpSecret = process.env.E2E_TOTP_SECRET;
  const authSecret = process.env.AUTH_SECRET;
  if (!totpSecret || !authSecret) throw new Error("Set E2E_TOTP_SECRET and AUTH_SECRET (the server's) for the owner's authenticator app");

  const passwordHash = await hashPassword(password);
  for (const user of Object.values(E2E_USERS)) {
    const fields = {
      name: user.name,
      role: user.role,
      passwordHash,
      emailVerified: true,
      mfaEnabled: false,
      mustChangePassword: false,
      disabledAt: null,
      // Sealed with AUTH_SECRET, the key lib/auth/mfa.ts opens factors with.
      ...(user.role === "SUPER_ADMIN" || user.role === "DEVELOPER"
        ? { totpSecretCipher: sealFactorSecret(totpSecret, authSecret), totpEnabledAt: new Date() }
        : { totpSecretCipher: null, totpEnabledAt: null }),
    };
    await db.user.upsert({ where: { email: user.email }, update: fields, create: { email: user.email, ...fields } });
  }

  // One saved credential sealed with the previous key (fake value), so the Re-encrypt flow has a row to reseal.
  const previousKey = process.env.AI_CREDENTIALS_KEY_PREVIOUS;
  if (previousKey) {
    const sealed = sealSecretSet(previousKey, "openrouter", { OPENROUTER_API_KEY: "sk-fake-e2e-previous-9999" });
    await db.aiCredential.upsert({
      where: { providerId: "openrouter" },
      update: { sealed, hints: { OPENROUTER_API_KEY: "9999" } },
      create: { providerId: "openrouter", sealed, hints: { OPENROUTER_API_KEY: "9999" } },
    });
  }

  const author = await db.user.findUniqueOrThrow({ where: { email: E2E_USERS.editor.email }, select: { id: true } });
  const hour = 60 * 60 * 1000;
  for (const post of Object.values(E2E_POSTS)) {
    const text = `${post.title}. ${post.body}`;
    const fields = {
      title: post.title,
      content: post.body,
      contentHtml: `<p>${post.body}</p>`,
      contentText: text,
      autoExcerpt: autoExcerptOf(text),
      topic: "Testing",
      tags: ["e2e"],
      status: post.status,
      publishedAt: post.status === "PUBLISHED" ? new Date(Date.now() - hour) : null,
      publishAt: null,
      authorId: author.id,
    };
    await db.post.upsert({ where: { slug: post.slug }, update: fields, create: { slug: post.slug, ...fields } });
  }

  const { email, media, storedMedia, lead, training, conversation, draft, product, mediaAccounts, mediaMove } = E2E_ROWS;
  const emailFields = { category: "test", recipient: email.recipient, subject: email.subject, status: "FAILED", errorClass: "not_configured", attempts: [] };
  await db.emailDelivery.upsert({ where: { id: email.id }, update: emailFields, create: { id: email.id, ...emailFields } });
  const mediaFields = { provider: "LOCAL" as const, accountId: "local", url: media.url, publicId: media.id, format: "webp", width: 1200, height: 800, sizeBytes: 1024, title: media.title, alt: media.title, folder: "e2e" };
  await db.mediaAsset.upsert({ where: { id: media.id }, update: mediaFields, create: { id: media.id, ...mediaFields } });
  const mediaKey = process.env.MEDIA_CREDENTIALS_KEY;
  if (!mediaKey) throw new Error("Set MEDIA_CREDENTIALS_KEY (the server's) for the media accounts");
  for (const { id, name } of mediaAccounts) {
    const fields = { provider: "cloudinary", name, settings: { cloudName: id }, sealed: sealMediaSecrets(mediaKey, id, { apiKey: "fake-e2e-key", apiSecret: "fake-e2e-secret" }), hints: {} };
    await db.mediaAccount.upsert({ where: { id }, update: fields, create: { id, ...fields } });
  }
  const moveFields = { fromAccountId: mediaAccounts[0].id, toAccountId: mediaAccounts[1].id, state: "paused", note: null };
  await db.mediaMove.upsert({ where: { id: mediaMove.id }, update: moveFields, create: { id: mediaMove.id, ...moveFields } });
  const moveItems = [
    { id: "e2emovefailed", label: mediaMove.failed, state: "failed", error: mediaMove.reason, switchedAt: null, cleanAfter: null },
    { id: "e2emovemoved", label: mediaMove.moved, state: "switched", error: null, switchedAt: new Date(), cleanAfter: new Date(Date.now() + 7 * 24 * hour) },
  ];
  for (const { id, ...item } of moveItems) {
    const fields = {
      ...item, moveId: mediaMove.id, entityType: "MediaAsset", entityId: id, resourceType: "image", format: "png", folder: "e2e", sizeBytes: 1024,
      fromProvider: "CLOUDINARY" as const, fromAccountId: mediaAccounts[0].id, fromPublicId: id, fromUrl: `https://res.cloudinary.com/e2e-account-one/image/upload/v1/${id}.png`,
    };
    await db.mediaMoveItem.upsert({ where: { id }, update: fields, create: { id, ...fields } });
  }
  const storedUrl = `https://res.cloudinary.com/${mediaAccounts[0].id}/raw/upload/v1/${storedMedia.id}.pdf`;
  const storedFields = { provider: "CLOUDINARY" as const, accountId: mediaAccounts[0].id, url: storedUrl, publicId: storedMedia.id, kind: "DOCUMENT" as const, format: "pdf", sizeBytes: 1024, title: storedMedia.title, folder: "e2e" };
  await db.mediaAsset.upsert({ where: { id: storedMedia.id }, update: storedFields, create: { id: storedMedia.id, ...storedFields } });
  const leadFields = { name: lead.name, email: lead.email, topic: "General", message: "A fixture inquiry for the detail page." };
  await db.inquiry.upsert({ where: { id: lead.id }, update: leadFields, create: { id: lead.id, ...leadFields } });
  const trainingFields = { question: training.question, answer: "A fixture answer.", isActive: false };
  await db.chatTrainingEntry.upsert({ where: { id: training.id }, update: trainingFields, create: { id: training.id, ...trainingFields } });
  await db.chatSession.upsert({ where: { sessionId: conversation.sessionId }, update: {}, create: { sessionId: conversation.sessionId, messagesCount: 2, inquiryId: lead.id, capturedLead: true } });
  const messages = [
    { id: "e2echatquestion", role: "user", content: "E2E fixture chat question?", createdAt: new Date(Date.now() - hour) },
    {
      id: "e2echatreply", role: "assistant", content: "E2E fixture chat reply.", createdAt: new Date(Date.now() - hour + 1000),
      provider: "e2e-provider", model: "e2e-model", search: "text", answered: false, rating: -1, ratedAt: new Date(),
      sources: [{ title: "E2E safe source", url: "/works" }, { title: "E2E unsafe source", url: "javascript:alert(1)" }],
    },
  ];
  for (const { id, ...fields } of messages) {
    await db.chatMessage.upsert({ where: { id }, update: fields, create: { id, sessionId: conversation.sessionId, ...fields } });
  }
  const draftFields = { question: draft.question, answer: "", origin: "person", state: "waiting" };
  await db.draftAnswer.upsert({ where: { id: draft.id }, update: draftFields, create: { id: draft.id, ...draftFields } });
  await db.product.upsert({ where: { id: product.id }, update: { name: product.name, slug: product.slug }, create: { id: product.id, name: product.name, slug: product.slug } });
  const monitorFields = { productId: product.id, kind: "HTTP" as const, name: product.monitorName, enabled: false, status: "DOWN" as const, config: { url: "http://127.0.0.1:9/" } };
  await db.monitor.upsert({ where: { id: product.monitorId }, update: monitorFields, create: { id: product.monitorId, ...monitorFields } });
  // One open and one closed Incident, so both history states render.
  const incidents = [
    { id: "e2eincidentopen", startedAt: new Date(Date.now() - hour), endedAt: null, lastMessage: "E2E open incident" },
    { id: "e2eincidentclosed", startedAt: new Date(Date.now() - 26 * hour), endedAt: new Date(Date.now() - 25 * hour), lastMessage: "E2E closed incident" },
  ];
  for (const { id, ...fields } of incidents) {
    await db.monitorIncident.upsert({ where: { id }, update: fields, create: { id, monitorId: product.monitorId, ...fields } });
  }

  console.log(`e2e fixtures ready: ${Object.keys(E2E_USERS).length} users, ${Object.keys(E2E_POSTS).length} posts, ${Object.keys(E2E_ROWS).length} rows`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

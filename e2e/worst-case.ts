// Worst realistic data for every public page and admin list (scripts/break-ui.mts).
// BREAK_DATA picks the dataset: "worst", "empty", "one" or "huge". Runs after
// e2e/fixtures.ts. Refuses any schema but `sahan_test`, like the fixtures.
// Every value is something a person could type, inside the limit its form accepts.
import type { Prisma } from "@prisma/client";

import { db } from "../lib/db/prisma";
import { schemaFromUrl } from "../lib/db/url";
import { allSections, getDefinition } from "../lib/cms/registry";
import { autoExcerptOf } from "../lib/blog/excerpt";
import { TOPICS_MAX } from "../lib/blog/topics/schema";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const pick = <T>(list: readonly T[], i: number) => list[i % list.length];
const pad = (i: number) => String(i).padStart(4, "0");

const NAMES = [
  "Aleksandra Wiśniewska-Kowalczyk", "Christopher Alexander Montgomery III", "Jo", "🦊 Fox", "Đặng Thị Ngọc Hân",
  "نور الهدى عبد الرحمن", "王秀英", "María José de la Cruz y Fernández", "J", "Seán O'Brien-Ó Súilleabháin", "dana", "👩🏽‍💻 Priya",
] as const;
const EMAILS = [
  "bartholomew.fitzgerald@northwind-industries-holdings.example.com", "a@b.test", "first.last+billing-notifications@example.com",
  "ops@sub.department.region.example.test", "aleksandra.wisniewska-kowalczyk@example.org",
] as const;
const TIMES = [0, 12 * DAY, 340 * DAY, 3 * 365 * DAY, 90_000, 26 * HOUR] as const;
const LONG_URL = "https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved";
const FILE = "Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf";
const CAMERA = "IMG_20250914_183022_HDR_portrait_edited_edited.HEIC";
const UA = "Mozilla/5.0 (Linux; Android 14; SM-S928B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 361.0.0.46.88 Android";
const ESCAPED = "<script>alert(1)</script> &amp; **bold**";
const PARAGRAPH = "We run eleven warehouses across four countries and every one of them keeps its own spreadsheet, so month end takes nine people the better part of a week. ";
const essay = (length: number) => PARAGRAPH.repeat(Math.ceil(length / PARAGRAPH.length)).slice(0, length).trim();

const PROJECTS = [
  { title: "Northwind Industries Holdings customer onboarding and compliance portal (phase 2)", tagline: "Know-your-customer checks, document collection and approvals for wholesale accounts in eleven countries, in one place", role: "Senior Product Design Engineer, Platform Infrastructure", organization: "Evision Information Technology Solutions (Private) Limited", year: "2019 — Present (maintenance)", image: "/__break/wide.svg", category: "product", status: "live", tech: 14 },
  { title: "Q", tagline: "Queue", role: "Dev", organization: null, year: "2025", image: null, category: "freelance", status: "private", tech: 0 },
  { title: "Benachrichtigungseinstellungen", tagline: "Kraftfahrzeughaftpflichtversicherung, digital abgeschlossen", role: "Full-stack engineer", organization: "Donaudampfschifffahrtsgesellschaft", year: "2024", image: "/__break/tall.svg", category: "contract", status: "upcoming", tech: 3 },
  { title: "Paramètres de confidentialité et de sécurité", tagline: "Consent records", role: "Engineer", organization: "Société d'Exploitation des Établissements Fernández & Fils", year: "2023", image: "/__break/missing.webp", category: "internal", status: "offline", tech: 1 },
  { title: ESCAPED, tagline: "Markup typed into a title", role: "Engineer", organization: "Acme", year: "2022", image: null, category: "internship", status: "unpublished", tech: 2 },
] as const;
const TECH = ["TypeScript", "customer-feedback-from-enterprise-onboarding", "Next.js", "React Native", "PostgreSQL", "Prisma", "Redis", "Amazon Web Services Elastic Container Service", "C", "Tailwind CSS", "GraphQL", "Docker", "Cloudflare", "OpenTelemetry"];

const POST_TITLES = [
  "What eleven warehouses, four countries and one very patient finance team taught me about replacing spreadsheets with software people actually want to open on a Monday morning",
  "Hi", "Benachrichtigungseinstellungen, Datenschutzgrundverordnung und Rechtsschutzversicherungsgesellschaften", ESCAPED,
  "Tại sao Đặng Thị Ngọc Hân viết lại toàn bộ hệ thống", "Why https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a broke",
];
const TAGS = ["design", "frontend", "q3", "urgent", "needs-review", "enterprise-onboarding-notes", "postgres", "react", "a", "case-study", "accessibility", "performance"];
const POST_HTML = `<p>${essay(400)}</p>
<h2>What the spreadsheet did that no one had written down before the migration started</h2><p>${LONG_URL}</p>
<table><thead><tr>${["Warehouse", "Country", "Pallets received", "Pallets dispatched", "Discrepancy", "Reconciled by", "Reconciled at"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr>${["Kraftfahrzeugzentrallager", "Germany", "12,345,678", "12,345,102", "-576", "Aleksandra Wiśniewska-Kowalczyk", "2025-12-31 23:30"].map((c) => `<td>${c}</td>`).join("")}</tr></tbody></table>
<h2>Fix</h2><pre><code>curl -sS -X POST "https://api.example.com/v1/workspaces/9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f/reconciliations?dryRun=true" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json"</code></pre>
<h3>Donaudampfschifffahrtsgesellschaftskapitän</h3><p>Inline code <code>org.springframework.beans.factory.support.DefaultListableBeanFactory</code> in a sentence.</p>
<blockquote><p>${essay(300)}</p></blockquote><ul><li>${essay(160)}</li><li>ok</li></ul>`;

async function clearLists() {
  // Children first. Users, roles, settings and saved AI and media credentials stay: the admin needs them to open.
  for (const model of [
    "auditLog", "emailDelivery", "inquiry", "chatMessage", "chatSession", "chatTrainingEntry", "draftAnswer", "feedback", "webhookEndpoint", "apiClient",
    "product", "trashItem", "blogTopic", "post", "mediaMove", "mediaAsset", "project", "experience", "serviceGroup", "skillGroup", "aiRequest", "aiUsageDaily", "chatTestQuestion",
  ] as const) await (db[model] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
}

/** Published page text at the length its form accepts, in words a site owner would write or translate. */
async function pageText() {
  const long: Record<string, Record<string, unknown>> = {
    "home.hero": { status: "Booked until March, taking calls for the spring", title: "Software for warehouses, clinics and schools that outgrew their spreadsheets years ago", subtitle: "Senior Product Design Engineer, Platform Infrastructure, working with teams in Sri Lanka, the United Kingdom, Germany and the Netherlands", primary: { label: "Tell me about the project you have in mind this quarter", href: "/contact" }, secondary: { label: "Benachrichtigungseinstellungen ansehen", href: "/works" } },
    "home.iam": { prefix: "Working as a senior", words: ["Donaudampfschifffahrtskapitän", "QA", "Platform infrastructure lead"], hint: "Tap here to read another one of my roles" },
    "home.why": { points: [{ icon: "layers", title: "Donaudampfschifffahrtsgesellschaft knows who to call", body: essay(300) }] },
    "home.finalCta": { title: "Have a spreadsheet eleven warehouses depend on, and nobody left who knows how it works?", subtitle: essay(200), primary: { label: "Tell me about the project you have in mind this quarter", href: "/contact" }, copyLabel: "Copy my email address to the clipboard", copiedLabel: "My email address is on your clipboard" },
    "about.hero": { titleLine1: "Donaudampfschifffahrtsgesellschaft. Entrepreneur.", titleLine2: "Senior Product Design Engineer, Platform Infrastructure.", description: essay(400), primaryLabel: "Tell me about your project", secondaryLabel: "Sicherheitseinstellungen lesen" },
    "about.services": { marqueeLabel: "Every service I offer today", ctaLabel: "Talk about a project with me" },
    "works.hero": { status: "Products, client sites and the systems behind them, from 2019 until now", title: "Everything I have built and shipped, including the parts that are not public yet.", description: essay(500) },
    "works.tabs": { allLabel: "Everything I have worked on so far", productsLabel: "Products with their own customers", clientLabel: "Client work, contracts and internships" },
    "contact.hero": { status: "Replies come from me, usually within two working days, sometimes three", title: "Let's talk about the spreadsheet that eleven warehouses depend on.", description: essay(200) },
  };
  for (const [id, data] of Object.entries(long)) {
    const [page, key] = id.split(".");
    const section = getDefinition(page, key);
    if (!section) throw new Error(`No section ${id}`);
    const parsed = section.schema.parse({ ...(section.defaults() as object), ...data }) as Prisma.InputJsonValue;
    const row = { data: parsed, status: "PUBLISHED" as const, publishedAt: new Date(), note: "Shortened the headline again after the call with legal, finance and the Rotterdam office" };
    await db.contentBlock.upsert({ where: { pageSlug_sectionSlug_version: { pageSlug: page, sectionSlug: key, version: 1 } }, update: row, create: { pageSlug: page, sectionSlug: key, version: 1, ...row } });
  }
}

async function works(count: number) {
  await db.project.createMany({
    data: Array.from({ length: count }, (_, i) => {
      const p = pick(PROJECTS, i);
      return {
        slug: `work-${pad(i)}`, title: p.title, tagline: p.tagline, description: i % 2 ? "Short." : essay(2000), role: p.role, organization: p.organization, organizationUrl: p.organization ? LONG_URL : null,
        category: p.category, status: p.status, platforms: i % 3 === 1 ? [] : ["android", "ios", "web", "web-admin"], tech: TECH.slice(0, p.tech), year: p.year, featured: i === 0, published: true, sortOrder: i, livePreview: false,
        links: p.status === "live" ? [{ kind: "website", url: LONG_URL, label: "Customer onboarding and compliance portal" }, { kind: "playstore", url: "https://example.com/p" }, { kind: "appstore", url: "https://example.com/a" }, { kind: "casestudy", url: "https://example.com/c" }, { kind: "facebook", url: "https://example.com/f" }] : [],
        ...(p.image ? { image: { src: p.image, alt: p.title } } : {}),
      };
    }),
  });
  await db.experience.createMany({
    data: Array.from({ length: Math.min(count, 12) }, (_, i) => ({
      company: pick(["Evision Information Technology Solutions (Private) Limited", "X", "Donaudampfschifffahrtsgesellschaft"], i), companyUrl: i % 2 ? null : LONG_URL,
      role: pick(["Senior Product Design Engineer, Platform Infrastructure", "Dev"], i), period: pick(["September 2019 — Present (part-time since 2023)", "2025"], i),
      type: pick(["full-time", "contract", "part-time", "internship", "freelance"], i), location: i % 2 ? null : "Llanfairpwllgwyngyll, Wales, United Kingdom (Remote)", highlights: i % 3 === 1 ? [] : [essay(600), "Ok."], current: i === 0, sortOrder: i,
    })),
  });
  for (let g = 0; g < Math.min(count, 3); g++) {
    const group = await db.serviceGroup.create({ data: { name: pick(["Benachrichtigungseinstellungen und Datenschutz", "AI", "Paramètres de confidentialité et de sécurité"], g), sortOrder: g } });
    await db.service.createMany({ data: Array.from({ length: count === 1 ? 1 : 5 }, (_, i) => ({ key: `svc-${g}-${i}`, groupId: group.id, iconKey: "Globe", name: pick(["Customer onboarding and compliance portals for wholesale accounts", "QA", "Kraftfahrzeughaftpflichtversicherung"], i), description: i % 2 ? "Yes." : essay(900), sortOrder: i })) });
    const skills = await db.skillGroup.create({ data: { key: `group-${g}`, label: pick(["Platform infrastructure and observability", "AI", "Datenschutzgrundverordnung"], g), sortOrder: g } });
    await db.skill.createMany({ data: Array.from({ length: count === 1 ? 1 : 8 }, (_, i) => ({ groupId: skills.id, name: `${pick(["Amazon Web Services Elastic Container Service", "C", "DefaultListableBeanFactory", "R"], i)}${i > 3 ? ` ${i}` : ""}`, abbr: pick(["AWS Elastic Container Service", "C"], i), type: pick(["Container orchestration platform", "Lang"], i), iconKey: "typescript", colorLight: "#3178C6", colorDark: "#3178C6", sortOrder: i })) });
  }
}

async function posts(count: number, authorId: string) {
  await db.post.createMany({
    data: Array.from({ length: count }, (_, i) => {
      const title = pick(POST_TITLES, i);
      const status = i < 4 || i % 4 ? ("PUBLISHED" as const) : pick(["DRAFT", "SCHEDULED", "ARCHIVED"] as const, i / 4);
      return {
        slug: `post-${pad(i)}`, title, content: POST_HTML, contentHtml: POST_HTML, contentText: essay(2000), autoExcerpt: autoExcerptOf(essay(600)), excerpt: i % 2 ? null : essay(500),
        topic: pick(["Enterprise onboarding and compliance engineering", "AI"], i), tags: i % 3 === 0 ? TAGS : [], status, readMinutes: pick([1, 142, 7], i),
        publishedAt: status === "PUBLISHED" ? ago(HOUR + i * DAY) : null, publishAt: status === "SCHEDULED" ? new Date(Date.now() + 3 * DAY) : null, authorId, seoTitle: i % 2 ? null : title.slice(0, 70),
      };
    }),
  });
}

async function people(count: number) {
  const hash = (await db.user.findFirstOrThrow()).passwordHash;
  const roles = (await db.role.findMany({ orderBy: { rank: "asc" }, select: { name: true } })).map((r) => r.name);
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `worstuser${pad(i)}`, email: i < EMAILS.length ? EMAILS[i] : `person${i}.${EMAILS[i % 3]}`, name: i === 4 ? null : pick(NAMES, i), role: pick(roles, i), passwordHash: hash,
    mfaEnabled: i % 2 === 0, mustChangePassword: i % 3 === 0, masked: i % 4 === 0, disabledAt: i % 5 === 3 ? ago(DAY) : null, lastLoginAt: i % 6 === 2 ? null : ago(pick(TIMES, i)),
  }));
  await db.user.createMany({ data: rows });
  await db.userSession.createMany({ data: rows.map((u, i) => ({ userId: u.id, ip: i % 2 ? "2001:0db8:85a3:0000:0000:8a2e:0370:7334" : "203.0.113.7", userAgent: UA, browser: "Instagram in-app browser", os: "Android 14", device: "Samsung Galaxy S24 Ultra (SM-S928B)", expiresAt: new Date(Date.now() + DAY), lastSeenAt: ago(pick(TIMES, i)) })) });
}

async function inbox(count: number) {
  const seq = Array.from({ length: count }, (_, i) => i);
  const [owner] = await db.user.findMany({ take: 1, select: { id: true, email: true } });
  await db.inquiry.createMany({ data: seq.map((i) => ({ id: `worstlead${pad(i)}`, name: pick(NAMES, i), email: pick(EMAILS, i), phone: i % 2 ? null : "+44 (0)20 7946 0958 ext. 1284", topic: pick(["Customer onboarding and compliance portal for wholesale accounts, phase 2, eleven countries", null, "Hi"], i), message: i % 2 ? "Line one\nLine two" : `${essay(1800)}\n${LONG_URL}`, status: pick(["NEW", "CONTACTED", "CLOSED", "SPAM"] as const, i), spamScore: pick([0, 142, 7], i), notes: i % 2 ? null : essay(900), userAgent: UA, pagePath: "/updates/what-eleven-warehouses-four-countries-and-one-very-patient-finance-team-taught-me?utm_source=newsletter", assigneeId: i % 2 ? null : owner.id, createdAt: ago(pick(TIMES, i)) })) });
  const service = await db.serviceGroup.findFirst({ select: { id: true } });
  await db.feedback.createMany({ data: seq.map((i) => ({ id: `worstfeedback${pad(i)}`, name: pick(NAMES, i), email: pick(EMAILS, i), roleLine: pick(["Senior Product Design Engineer, Platform Infrastructure at Northwind Industries Holdings", null, "CEO"], i), message: i % 3 === 0 ? essay(1000) : i % 3 === 1 ? "Good work, thank you." : `${ESCAPED} ${LONG_URL}`, rating: pick([5, null, 1], i), avatarUrl: i % 4 === 0 ? "/__break/missing.webp" : i % 4 === 2 ? "/__break/wide.svg" : null, serviceGroupId: i % 2 ? null : (service?.id ?? null), status: i < 9 || i % 3 ? ("APPROVED" as const) : pick(["PENDING", "REJECTED"] as const, i / 3), featured: i < 6, sortOrder: i, approvedAt: ago(i * HOUR), createdAt: ago(pick(TIMES, i)) })) });
  await db.emailDelivery.createMany({ data: seq.map((i) => ({ category: pick(["contact", "security", "invite"], i), provider: pick(["resend", null], i), recipient: pick(EMAILS, i), recipients: i % 5 ? 1 : 12, subject: pick([`New inquiry from ${NAMES[0]}: Customer onboarding and compliance portal for wholesale accounts, phase 2`, "Hi", ESCAPED], i), status: pick(["SENT", "FAILED", "delivered", "bounced"], i), errorClass: i % 4 === 1 ? "resend_transport" : null, attempts: [], createdAt: ago(pick(TIMES, i)) })) });
  await db.auditLog.createMany({ data: seq.map((i) => ({ actorId: i % 3 ? owner.id : null, actorEmail: pick(EMAILS, i), actorRole: "SUPER_ADMIN", action: pick(["media.account.credentials.reencrypted", "post.publish", "user.session.revoked_by_administrator"], i), entityType: pick(["MediaAccount", "Post"], i), entityId: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f", before: { title: POST_TITLES[0] }, after: { title: POST_TITLES[1], url: LONG_URL }, ip: "2001:0db8:85a3:0000:0000:8a2e:0370:7334", userAgent: UA, createdAt: ago(pick(TIMES, i)) })) });
  await db.chatSession.createMany({ data: seq.map((i) => ({ sessionId: `9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c${String(i).padStart(6, "0")}`, messagesCount: pick([1, 1284, 0], i), capturedLead: i % 2 === 0, leadName: i % 2 ? null : pick(NAMES, i), leadContact: i % 2 ? null : pick(EMAILS, i), pagePath: "/updates/what-eleven-warehouses-four-countries-and-one-very-patient-finance-team-taught-me", createdAt: ago(pick(TIMES, i)) })) });
  await db.chatMessage.createMany({ data: [0, 1, 2, 3].map((i) => ({ sessionId: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c000000", role: i % 2 ? "assistant" : "user", content: i === 0 ? LONG_URL : i === 1 ? essay(3000) : i === 2 ? "?" : ESCAPED, model: i % 2 ? "accounts/fireworks/models/llama-v3p1-405b-instruct-long-context-preview" : null, provider: i % 2 ? "openrouter" : null, latencyMs: 128_412, tokens: 1_284_000, createdAt: ago(HOUR - i * 1000) })) });
  await db.chatTrainingEntry.createMany({ data: seq.map((i) => ({ id: `worsttraining${pad(i)}`, category: pick(["Customer onboarding and compliance portals for wholesale accounts", "FAQ"], i), question: i % 2 ? "Price?" : essay(600), answer: essay(1500), priority: pick([100, 0], i), isActive: i % 3 !== 1 })) });
  await db.draftAnswer.createMany({ data: seq.map((i) => ({ id: `worstdraft${pad(i)}`, question: i % 2 ? LONG_URL : essay(600), answer: i % 2 ? "" : essay(900), origin: "person", state: "waiting", askCount: pick([1, 1284, 0], i) })) });
}

async function operations(count: number) {
  const seq = Array.from({ length: count }, (_, i) => i);
  await db.mediaAsset.createMany({ data: seq.map((i) => ({ id: `worstmedia${pad(i)}`, provider: "LOCAL" as const, accountId: "local", publicId: `worst-${i}`, kind: pick(["IMAGE", "IMAGE", "IMAGE", "DOCUMENT", "VIDEO", "AUDIO"] as const, i), url: pick(["/__break/wide.svg", "/__break/tall.svg", "/__break/missing.webp", "/__break/missing.pdf", "/__break/missing.mp4", "/__break/missing.mp3"], i), format: pick(["svg", "svg", "webp", "pdf", "mp4", "mp3"], i), width: i % 6 < 3 ? 4000 : null, height: i % 6 < 3 ? 200 : null, sizeBytes: pick([1, 2_147_483_647, 1284], i), title: pick([FILE, CAMERA, null, "a"], i), alt: i % 2 ? null : essay(200), tags: i % 2 ? [] : TAGS, folder: pick(["customer-feedback-from-enterprise-onboarding", "e2e"], i) })) });
  await db.trashItem.createMany({ data: seq.map((i) => ({ entityType: pick(["Post", "Project", "Feedback", "MediaAsset"], i), entityId: `gone-${i}`, label: pick([POST_TITLES[0], "J", FILE], i), data: {}, deletedAt: ago(pick([0, 12 * DAY, 29 * DAY], i)) })) });
  await db.blogTopic.createMany({ data: seq.slice(0, TOPICS_MAX).map((i) => ({ title: pick([POST_TITLES[0], "AI"], i), notes: i % 2 ? "" : essay(900), length: "Medium", tone: "Professional", position: i, state: pick(["waiting", "failed"], i), error: i % 2 ? "openrouter/accounts/fireworks/models/llama-v3p1-405b-instruct: 429 Too Many Requests, retry after 86400 seconds" : null })) });
  for (const i of seq.slice(0, 300)) {
    const client = await db.apiClient.create({ data: { name: pick(["Northwind Industries Holdings customer onboarding portal (production)", "x"], i), keyId: `ck_9f8e7d6c5b4a4c3d8e2f1a0b9c8d7e6f${pad(i)}`, secretCipher: "none", lastUsedAt: i % 2 ? null : ago(pick(TIMES, i)) } });
    await db.apiClientUsage.create({ data: { clientId: client.id, day: new Date(new Date().toISOString().slice(0, 10)), ok: i % 2 ? 1 : 12_345_678, limited: 1284, failed: i % 2 } });
    const hook = await db.webhookEndpoint.create({ data: { url: `${LONG_URL}&n=${i}`, description: i % 2 ? "" : essay(180), secretCipher: "none", events: ["post.published", "project.updated"], active: false } });
    await db.webhookDelivery.create({ data: { endpointId: hook.id, event: "post.published", payload: {}, idempotencyKey: `worst-${i}`, status: pick(["FAILED", "DELIVERED", "PENDING"] as const, i), attempts: pick([1, 12], i), responseStatus: i % 2 ? null : 503, lastError: i % 2 ? null : "connect ETIMEDOUT 2001:0db8:85a3:0000:0000:8a2e:0370:7334:443 after 10000 ms while waiting for the TLS handshake" } });
    const product = await db.product.create({ data: { name: pick(["Northwind Industries Holdings customer onboarding and compliance portal", "Q"], i), slug: `product-${i}`, notes: i % 2 ? null : essay(900) } });
    for (let m = 0; m < (i % 3 === 2 ? 0 : i % 2 ? 1 : 14); m++) {
      const monitor = await db.monitor.create({ data: { productId: product.id, kind: "HTTP", name: pick(["Benachrichtigungseinstellungen production health endpoint, Frankfurt region", "x"], m), enabled: false, status: pick(["DOWN", "UP", "UNKNOWN"] as const, m), config: { url: `http://sub.department.region.northwind-industries-holdings.example.test/health/${m}` }, lastCheckedAt: ago(pick(TIMES, m)) } });
      await db.monitorCheck.createMany({ data: [1, 2, 3].map((n) => ({ monitorId: monitor.id, at: ago(n * HOUR), ok: n > 1, latencyMs: pick([3, 128_412], n), message: LONG_URL })) });
      if (m % 3 === 0) await db.monitorIncident.create({ data: { monitorId: monitor.id, startedAt: ago(1284 * HOUR), endedAt: m ? ago(HOUR) : null, lastMessage: `GET ${LONG_URL} answered 503 Service Unavailable (expected 200)` } });
    }
  }
  const model = (i: number) => pick(["accounts/fireworks/models/llama-v3p1-405b-instruct-long-context-preview", "o3"], i);
  await db.aiRequest.createMany({ data: seq.map((i) => ({ requestId: `9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c${String(i).padStart(6, "0")}`, purpose: pick(["chat", "blog"], i), providerId: "openrouter", model: model(i), result: pick(["ok", "failed"], i), errorClass: i % 2 ? "paid_model_blocked" : null, ms: pick([1, 128_412], i), inputTokens: 1_284_000, outputTokens: i % 2 ? null : 1, costMicros: i % 2 ? null : BigInt(12_345_678_900), createdAt: ago(i * 60_000) })) });
  await db.aiUsageDaily.createMany({ data: [0, 1].map((i) => ({ day: new Date(new Date().toISOString().slice(0, 10)), providerId: "openrouter", model: model(i), purpose: "chat", requests: i ? 1 : 1_284_000, failures: i, inputTokens: BigInt(98_765_432_100), outputTokens: BigInt(1), costMicros: i ? BigInt(1) : BigInt(12_345_678_900), ms: BigInt(128_412) })) });
}

async function main() {
  const schema = schemaFromUrl(process.env.DATABASE_URL);
  if (schema !== "sahan_test") throw new Error(`worst-case data only goes into the sahan_test schema, not "${schema}"`);
  const mode = process.env.BREAK_DATA;
  const sizes: Record<string, number> = { empty: 0, one: 1, worst: 30, huge: 1284 };
  const count = sizes[mode ?? ""];
  if (count === undefined) throw new Error("Set BREAK_DATA to worst, empty, one or huge");

  await clearLists();
  // With no post rows at all the site shows its built-in updates (lib/blog/queries.ts); a lone draft shows the real empty page.
  if (mode === "empty") await db.post.create({ data: { slug: "first-draft", title: "First draft", content: "", contentHtml: "", contentText: "", topic: "General" } });
  if (count > 0) {
    const owner = await db.user.findFirstOrThrow({ select: { id: true } });
    if (mode !== "one") await pageText();
    // 1,284 works or feedback entries never happen on this site: 120 is a long career.
    await works(Math.min(count, mode === "worst" ? 10 : 120));
    await posts(count, owner.id);
    if (mode !== "one") await people(count);
    await inbox(count);
    await operations(count);
  }
  if (mode === "worst") await db.user.update({ where: { email: "owner@e2e.test" }, data: { name: "Aleksandra Wiśniewska-Kowalczyk Montgomery-Fitzgerald" } });
  console.log(`worst-case data ready: ${mode}, ${count} rows a list, ${allSections().length} page sections checked`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

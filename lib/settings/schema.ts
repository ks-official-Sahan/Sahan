import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { CHAT_REPLY_LENGTHS, CHAT_TONES, MAX_PERSONALITY_LENGTH } from "@sahan-sac/chat-kit/types";
import { ORDERABLE_PROVIDERS } from "@sahan-sac/email-kit/env";
import { z } from "zod";

import { CHAT_PAGE_KEYS, MAX_QUESTION_LENGTH, MAX_SUGGESTED_QUESTIONS } from "@/lib/chatbot/pages";

// Settings schema with zod validation and defaults. Each key can be stored or
// retrieved independently. All schemas must declare their types so getSettings
// and updateSetting can be type-safe. Design: docs/plan/admin-cms-adr.md, Step 16.

// Features: feature flag switches for gradual rollouts. Maintenance has its
// own dedicated "maintenance" key below (the one the proxy actually reads),
// so it is deliberately not duplicated here: a flag here that looked like it
// controlled maintenance but did not would be a trap for whoever edits it.
export const featuresSchema = z.object({
  // Whether the chatbot widget mounts on the public site at all. Distinct
  // from chatbot.config.enabled, which governs whether the mounted widget
  // answers (a maintenance-style pause without hiding the widget entirely).
  chatbotEnabled: z.boolean().default(true),
  readMoreEnabled: z.boolean().default(true),
});
export type Features = z.infer<typeof featuresSchema>;

// Maintenance: toggle and metadata
export const maintenanceSchema = z.object({
  enabled: z.boolean().default(false),
  reason: z.string().default("Site under maintenance. Please try again later."),
  estimatedEndTime: z.string().datetime().optional(), // ISO 8601
});
export type Maintenance = z.infer<typeof maintenanceSchema>;

// Security: IP allowlist for admin access
export const ipAllowlistSchema = z.object({
  enabled: z.boolean().default(false),
  ips: z.array(z.string()).default([]), // IPv4, IPv6, CIDR notation
  description: z.string().default(""),
});
export type IpAllowlist = z.infer<typeof ipAllowlistSchema>;

/**
 * The IPs the proxy enforces: the list only while the allowlist is switched
 * on. Turning it off keeps the saved entries for later but must stop
 * enforcing them, or an admin who switched it off is still locked out.
 */
export function enforcedIpAllowlist(setting: IpAllowlist | null | undefined): string[] {
  return setting?.enabled ? setting.ips : [];
}

const suggestedQuestionsSchema = z
  .array(z.string().trim().min(1).max(MAX_QUESTION_LENGTH, `Keep each question under ${MAX_QUESTION_LENGTH + 1} characters.`))
  .max(MAX_SUGGESTED_QUESTIONS, `Use at most ${MAX_SUGGESTED_QUESTIONS} questions.`);

// Chatbot: configuration for the chatbot widget. Every field needs a default and
// no field may become stricter: a stored row that fails here reads as all defaults.
export const chatbotConfigSchema = z.object({
  enabled: z.boolean().default(true),
  tone: z.enum(CHAT_TONES).default("professional"),
  greeting: z.string().default("Hi! How can I help you today?"),
  personality: z.string().trim().max(MAX_PERSONALITY_LENGTH, `Keep the personality under ${MAX_PERSONALITY_LENGTH + 1} characters.`).default(""),
  replyLength: z.enum(CHAT_REPLY_LENGTHS).default("medium"),
  // Shown on every page without its own list in pageQuestions.
  suggestedQuestions: suggestedQuestionsSchema.default([]),
  pageQuestions: z.partialRecord(z.enum(CHAT_PAGE_KEYS), suggestedQuestionsSchema).default({}),
  // Pages that do not load the chatbot. Off is stored, so a new page shows it.
  hiddenPages: z.array(z.enum(CHAT_PAGE_KEYS)).default([]),
  trainingDataVersion: z.number().default(0),
  // AI replies a day (UTC) for the whole site; 0 means none (lib/chatbot/daily-limit.ts).
  dailyReplyLimit: z
    .number({ error: "Enter a whole number." })
    .int("Enter a whole number.")
    .min(0, "Use 0 or more.")
    .max(100_000, "Use at most 100,000.")
    .default(500),
});
export type ChatbotConfig = z.infer<typeof chatbotConfigSchema>;

// Email: routing configuration
export const emailRoutingSchema = z.object({
  inboxEmail: z.string().email().optional(),
  notificationEmail: z.string().email().optional(),
  autoReplyEnabled: z.boolean().default(true),
  // Send a redacted copy (no links) of account emails to EMAIL_CC. Off has no
  // effect while EMAIL_CC is empty (lib/email/account-mail.ts).
  authCopyEnabled: z.boolean().default(true),
  // Providers to try first (primary, then secondary). Configured providers
  // left out follow in the default order: Brevo API, Resend, Brevo SMTP.
  // Empty: EMAIL_PROVIDER_ORDER, then the default (lib/email/index.ts).
  providerOrder: z.array(z.enum(ORDERABLE_PROVIDERS)).max(3).default([]),
});
export type EmailRouting = z.infer<typeof emailRoutingSchema>;

// AI: standing guidance the owner writes for the models (voice, facts, do and
// don't). Global applies everywhere, then each feature's own is added after
// it (lib/ai/context.ts). Appended after each prompt's fixed rules, so it
// steers but never overrides them (@sahan-sac/ai-core/guard guidanceSection).
export const AI_CONTEXT_SCOPES = ["global", "blog", "seo", "chatbot"] as const;
export type AiContextScope = (typeof AI_CONTEXT_SCOPES)[number];
export const MAX_AI_CONTEXT_LENGTH = 6000;
const aiContextText = z.string().trim().max(MAX_AI_CONTEXT_LENGTH, `Use at most ${MAX_AI_CONTEXT_LENGTH} characters.`).default("");
export const aiContextSchema = z.object({
  global: aiContextText,
  blog: aiContextText,
  seo: aiContextText,
  chatbot: aiContextText,
});
export type AiContext = z.infer<typeof aiContextSchema>;

// RBAC: seed version for tracking permission matrix changes
export const rbacSeedVersionSchema = z.object({
  version: z.number().default(1),
  lastUpdated: z.string().datetime().optional(),
});
export type RbacSeedVersion = z.infer<typeof rbacSeedVersionSchema>;

// SEO: llms.txt content, regenerated on demand from real site data and
// persisted here (not the filesystem — Vercel's runtime filesystem is
// read-only outside /tmp, so writing to public/llms.txt from a Server
// Action would throw on every deploy). /llms.txt falls back to generating
// it on the fly when nobody has regenerated it yet, so it is never a 404.
export const llmsTxtSchema = z.object({
  content: z.string().default(""),
  generatedAt: z.string().datetime().optional(),
});
export type LlmsTxt = z.infer<typeof llmsTxtSchema>;

// Developer masking (lib/auth/mask.ts): every DEVELOPER shown to everyone
// else as a SUPER_ADMIN. Developers also mask themselves one by one
// (users.masked). Developers only, never public.
export const developerMaskSchema = z.object({
  global: z.boolean().default(false),
});
export type DeveloperMaskSetting = z.infer<typeof developerMaskSchema>;

// Passwordless sign-in with a passkey alone (lib/actions/auth.ts). Off until a
// DEVELOPER switches it on; never public.
export const passkeySignInSchema = z.object({
  enabled: z.boolean().default(false),
});
export type PasskeySignInSetting = z.infer<typeof passkeySignInSchema>;

// The owner's privacy approval for the chatbot (lib/chatbot/privacy.ts). Both dates
// are set by a DEVELOPER only, never by a general settings save or reset: the first
// records that the new /privacy wording is live, the second starts deletion. Never public.
export const chatbotPrivacySchema = z.object({
  wordingLiveAt: z.iso.datetime().nullable().default(null),
  deletionStartedAt: z.iso.datetime().nullable().default(null),
});
export type ChatbotPrivacySetting = z.infer<typeof chatbotPrivacySchema>;

// The two AI uses of visitors' words (lib/chatbot/improve/switches.ts). `approval` is
// the wordingLiveAt they were saved under; with another value both count as off.
export const chatbotAiUsesSchema = z.object({
  weeklyDrafts: z.boolean().default(false),
  leadDrafts: z.boolean().default(false),
  approval: z.string().nullable().default(null),
});
export type ChatbotAiUsesSetting = z.infer<typeof chatbotAiUsesSchema>;

// The signed GitHub feed (/api/github/v1, lib/github-feed). Repos are GitHub's
// numeric ids. A private repo is left out unless listed in shownPrivate; private
// events are shown without their repo name. Never public: it names private repos.
const repoIds = z.array(z.number().int().positive()).max(500).default([]);
export const githubFeedSchema = z.object({
  featured: repoIds,
  hidden: repoIds,
  shownPrivate: repoIds,
  showPublicEvents: z.boolean().default(true),
  showPrivateEvents: z.boolean().default(false),
});
export type GitHubFeedSetting = z.infer<typeof githubFeedSchema>;

// The owner's npm packages (lib/npm). Every package is public on npm already, so
// "hidden" only keeps one off this site and the feed. Featured ones come first,
// in the order listed. The same shape is a client's own choice (lib/api-clients/config.ts).
export const PACKAGE_NAME = /^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/;
const packageNames = z.array(z.string().max(214).regex(PACKAGE_NAME)).max(200).default([]);
export const packageChoiceSchema = (showByDefault: boolean) =>
  z.object({ show: z.boolean().default(showByDefault), hidden: packageNames, featured: packageNames });
export const sitePackagesSchema = packageChoiceSchema(true);

// Owner-only record of the GitHub token expiry reminders already emailed
// (lib/cron/token-expiry.ts). Never public.
export const tokenReminderSchema = z.object({
  expiresAt: z.string().nullable().default(null),
  thresholds: z.array(z.union([z.literal(7), z.literal(1), z.literal(0)])).max(3).default([]),
});
export type PackageChoice = z.infer<typeof sitePackagesSchema>;

// The Topic queue's daily schedule (lib/blog/topics/schedule.ts), off until someone
// who can publish turns it on, and what a new topic starts with.
export const blogQueueSchema = z.object({
  enabled: z.boolean().default(false),
  length: z.enum(WRITING_LENGTHS).default("Medium"),
  tone: z.enum(WRITING_TONES).default("Professional"),
});
export type BlogQueue = z.infer<typeof blogQueueSchema>;

// When the site saves the database's free allowance, and what then uses its
// fallback (lib/neon/). Every limit can be moved or switched off on its own.
// Both stay below the fixed hold at 95% (lib/neon/budget.ts, HOLD_AT): no setting may reach it.
export const LIMIT_RANGE = { save: { min: 10, max: 93 }, stop: { min: 11, max: 94 }, warn: { min: 10, max: 99 } } as const;

const percent = ({ min, max }: { min: number; max: number }, fallback: number) =>
  z.number("Enter a whole number.").int("Enter a whole number.").min(min, `Use ${min} or more.`).max(max, `Use ${max} or less.`).default(fallback);

const usageLimitSchema = z
  .object({
    enabled: z.boolean().default(true),
    savePercent: percent(LIMIT_RANGE.save, 70),
    stopPercent: percent(LIMIT_RANGE.stop, 80),
  })
  .refine((limit) => limit.savePercent < limit.stopPercent, { path: ["stopPercent"], message: "Must be higher than the saving level." })
  .prefault({});

export const databaseLimitsSchema = z.object({
  compute: usageLimitSchema,
  transfer: usageLimitSchema,
  // Full storage does not stop the database, so it only warns.
  storage: z.object({ enabled: z.boolean().default(true), warnPercent: percent(LIMIT_RANGE.warn, 90) }).prefault({}),
  // Save early when the month's use so far would not last to its end.
  pace: z.boolean().default(true),
  // Off: that part keeps using the database directly at every level.
  fallbacks: z
    .object({
      chat: z.boolean().default(true),
      forms: z.boolean().default(true),
      email: z.boolean().default(true),
      jobs: z.boolean().default(true),
      feeds: z.boolean().default(true),
      pages: z.boolean().default(true),
    })
    .prefault({}),
});
export type DatabaseLimits = z.infer<typeof databaseLimitsSchema>;
export type FallbackArea = keyof DatabaseLimits["fallbacks"];

// Union of all setting keys and their schemas
export const SETTING_SCHEMAS = {
  "features": featuresSchema,
  "maintenance": maintenanceSchema,
  "security.ipAllowlist": ipAllowlistSchema,
  "chatbot.config": chatbotConfigSchema,
  "chatbot.privacy": chatbotPrivacySchema,
  "chatbot.aiUses": chatbotAiUsesSchema,
  "email.routing": emailRoutingSchema,
  "ai.context": aiContextSchema,
  "rbac.seedVersion": rbacSeedVersionSchema,
  "seo.llmsTxt": llmsTxtSchema,
  "security.mask": developerMaskSchema,
  "security.passkeySignIn": passkeySignInSchema,
  "github.feed": githubFeedSchema,
  "npm.packages": sitePackagesSchema,
  "github.tokenReminder": tokenReminderSchema,
  "blog.queue": blogQueueSchema,
  "database.limits": databaseLimitsSchema,
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type SettingValueOf<K extends SettingKey> = z.infer<(typeof SETTING_SCHEMAS)[K]>;

export const isSettingKey = (key: string): key is SettingKey => key in SETTING_SCHEMAS;

export function getSettingSchema<K extends SettingKey>(key: K): (typeof SETTING_SCHEMAS)[K] {
  return SETTING_SCHEMAS[key];
}

// Parse and validate a setting value with its schema
export function validateSetting<K extends SettingKey>(key: K, value: unknown): SettingValueOf<K> {
  return getSettingSchema(key).parse(value) as SettingValueOf<K>;
}

// Get the default value for a setting
export function getSettingDefault<K extends SettingKey>(key: K): SettingValueOf<K> {
  return getSettingSchema(key).parse({}) as SettingValueOf<K>;
}

// All settings with their defaults
export const DEFAULT_SETTINGS: Record<SettingKey, unknown> = {
  "features": getSettingDefault("features"),
  "maintenance": getSettingDefault("maintenance"),
  "security.ipAllowlist": getSettingDefault("security.ipAllowlist"),
  "chatbot.config": getSettingDefault("chatbot.config"),
  "chatbot.privacy": getSettingDefault("chatbot.privacy"),
  "chatbot.aiUses": getSettingDefault("chatbot.aiUses"),
  "email.routing": getSettingDefault("email.routing"),
  "ai.context": getSettingDefault("ai.context"),
  "rbac.seedVersion": getSettingDefault("rbac.seedVersion"),
  "seo.llmsTxt": getSettingDefault("seo.llmsTxt"),
  "security.mask": getSettingDefault("security.mask"),
  "security.passkeySignIn": getSettingDefault("security.passkeySignIn"),
  "github.feed": getSettingDefault("github.feed"),
  "npm.packages": getSettingDefault("npm.packages"),
  "github.tokenReminder": getSettingDefault("github.tokenReminder"),
  "blog.queue": getSettingDefault("blog.queue"),
  "database.limits": getSettingDefault("database.limits"),
};

// Public settings: subset safe to expose to client-side or caching layers
export const publicSettingKeys = new Set<SettingKey>([
  "features",
  "chatbot.config",
  "maintenance", // Only the enabled flag for the client to know maintenance is on
]);

export function isPublicSetting(key: SettingKey): boolean {
  return publicSettingKeys.has(key);
}

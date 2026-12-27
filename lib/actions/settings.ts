"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, fieldErrorsFrom, type ActionState } from "@/lib/actions/state";
import { countText } from "@/lib/admin/format";
import { blogPublishJob, housekeepingPruneJob, sessionCleanupJob } from "@/lib/cron/jobs";
import { signInLinkRenewJob } from "@/lib/cron/sign-in-links";
import { auditSafe } from "@/lib/admin/audit";
import { hasPermission } from "@/lib/auth/dal";
import { SUPER_ROLE, type Permission } from "@/lib/auth/permissions";
import { invalidate } from "@/lib/cache/invalidate";
import { forAiAvailability } from "@/lib/cache/plan";
import { parseChatbotConfigForm } from "@/lib/chatbot/config-form";
import { requeueSetAside } from "@/lib/neon/outbox";
import { forgetNeonState } from "@/lib/neon/rest";
import { isIpAllowed, isValidAllowlistEntry } from "@/lib/security/allowlist";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { parseDatabaseLimitsForm } from "@/lib/settings/database-limits-form";
import {
  aiContextSchema,
  DEFAULT_SETTINGS,
  emailRoutingSchema,
  featuresSchema,
  getSettingSchema,
  ipAllowlistSchema,
  maintenanceSchema,
  type SettingKey,
} from "@/lib/settings/schema";
import { clearAllCaches, getSetting, updateSetting } from "@/lib/settings/service";

// Server actions for the settings screen. Every mutation authorizes first (a
// Server Function is a public endpoint), validates with the setting's own
// zod schema, and lets updateSetting() write the audit row and invalidate
// caches in one place. Design: docs/plan/admin-cms-adr.md, Step 16.

const ADMIN_SETTINGS_PATH = "/admin/settings";
// Guidance and the chatbot settings moved off Settings (#146); their stored keys did not change.
const BLOG_WRITER_PATH = "/admin/ai/blog";
const CHATBOT_SETTINGS_PATH = "/admin/chatbot/settings";

function checkbox(formData: FormData, name: string): boolean {
  return formData.get(name) === "on" || formData.get(name) === "true";
}

function textOrUndefined(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function updateFeaturesAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  // The chatbot switch moved to Chatbot settings (#146): the stored flag is carried forward unchanged.
  const current = await getSetting("features");
  const parsed = featuresSchema.safeParse({
    chatbotEnabled: current.chatbotEnabled,
    readMoreEnabled: checkbox(formData, "readMoreEnabled"),
  });
  if (!parsed.success) return fail("Could not save feature flags.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("features", parsed.data, authz.user);
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done("Feature flags updated.");
}

export async function updateMaintenanceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const estimatedEndTime = textOrUndefined(formData, "estimatedEndTime");
  const parsed = maintenanceSchema.safeParse({
    enabled: checkbox(formData, "enabled"),
    reason: textOrUndefined(formData, "reason") ?? maintenanceSchema.parse({}).reason,
    // The field is a plain datetime-local input; convert to ISO only when set.
    estimatedEndTime: estimatedEndTime ? new Date(estimatedEndTime).toISOString() : undefined,
  });
  if (!parsed.success) return fail("Could not save maintenance mode.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("maintenance", parsed.data, authz.user);
  // updateSetting() already saved and audited the row transactionally; this
  // is a second, higher-level event, so a failure here must not report the
  // already-successful save as failed.
  await auditSafe({
    action: "maintenance.toggled",
    actor: { id: authz.user.id, email: authz.user.email },
    entityType: "Setting",
    entityId: "maintenance",
    after: { enabled: parsed.data.enabled },
  });
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done(parsed.data.enabled ? "Maintenance mode is on." : "Maintenance mode is off.");
}

/**
 * Saves the admin IP allowlist. Lock-out guard: when the list is being
 * turned on with at least one entry, and the caller's own IP is known (not
 * UNKNOWN_IP — see R22 and proxy.ts), that IP must match the new list, or the
 * save is refused. When the IP cannot be determined at all (no
 * TRUSTED_PROXY_HOPS, or off Vercel), the guard cannot verify anything either
 * way, so it lets the save through with a warning: the proxy itself fails
 * open on an unknown IP (documented in proxy.ts), so an unverifiable save
 * here does not risk a silent full lockout, only a filter that cannot be
 * enforced until TRUSTED_PROXY_HOPS is set.
 */
export async function updateIpAllowlistAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageIpAllowlist");
  if (!authz.ok) return fail(authz.error);

  const raw = String(formData.get("ips") ?? "");
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const invalid = lines.filter((line) => !isValidAllowlistEntry(line));
  if (invalid.length > 0) {
    return fail(`Not a valid IP or CIDR range: ${invalid[0]}`, { ips: `Not a valid IP or CIDR range: ${invalid[0]}` });
  }

  const enabled = checkbox(formData, "enabled");
  const description = textOrUndefined(formData, "description") ?? "";

  const parsed = ipAllowlistSchema.safeParse({ enabled, ips: lines, description });
  if (!parsed.success) return fail("Could not save the IP allowlist.", fieldErrorsFrom(parsed.error.issues));

  if (enabled && lines.length > 0) {
    const callerIp = clientIp(await headers());
    if (callerIp !== UNKNOWN_IP && !isIpAllowed(callerIp, lines)) {
      return fail(
        `Your current IP (${callerIp}) is not in this list. Add it first, or you will be locked out.`,
        { ips: "Your current IP is not in this list." }
      );
    }
  }

  await updateSetting("security.ipAllowlist", parsed.data, authz.user);
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done(enabled ? "IP allowlist is on." : "IP allowlist is off.");
}

export async function updateChatbotConfigAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageChatbot");
  if (!authz.ok) return fail(authz.error);

  // trainingDataVersion is bumped by the chatbot training screen (step 15),
  // never by this form, and `enabled` is the chatbot switch (Chatbot settings):
  // both are carried forward unchanged here.
  const current = await getSetting("chatbot.config");
  const parsed = parseChatbotConfigForm(current, formData);
  if (!parsed.ok) return fail("Could not save the chatbot configuration.", parsed.fieldErrors);

  await updateSetting("chatbot.config", parsed.value, authz.user);
  await auditSafe({
    action: "chatbot.config.updated",
    actor: { id: authz.user.id, email: authz.user.email },
    entityType: "Setting",
    entityId: "chatbot.config",
    after: parsed.value,
  });
  revalidatePath(CHATBOT_SETTINGS_PATH);
  revalidatePath("/admin/ai");
  return done("Chatbot configuration updated.");
}

export async function updateEmailRoutingAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const parsed = emailRoutingSchema.safeParse({
    inboxEmail: textOrUndefined(formData, "inboxEmail"),
    notificationEmail: textOrUndefined(formData, "notificationEmail"),
    autoReplyEnabled: checkbox(formData, "autoReplyEnabled"),
    authCopyEnabled: checkbox(formData, "authCopyEnabled"),
    // Primary then secondary; "default" or a repeat leaves that slot to the default order.
    providerOrder: [...new Set([formData.get("primaryProvider"), formData.get("secondaryProvider")])].filter(
      (value): value is string => typeof value === "string" && value !== "" && value !== "default"
    ),
  });
  if (!parsed.success) return fail("Could not save email routing.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("email.routing", parsed.data, authz.user);
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done("Email routing updated.");
}

/**
 * When the site saves the database's free allowance, and which parts then use
 * their fallback. The same gate as maintenance mode: manageSettings, no MFA
 * window. No value here can reach the fixed hold at 95% (the schema refuses it).
 */
export async function updateDatabaseLimitsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const parsed = parseDatabaseLimitsForm(formData);
  if (!parsed.ok) return fail("Could not save the database limits. Check the marked fields.", parsed.fieldErrors);

  await updateSetting("database.limits", parsed.value, authz.user);
  // This instance follows the new limits now; the others within a minute or two.
  forgetNeonState();
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done("Database limits saved. The whole site follows them within a minute or two.");
}

/** Puts the writes that could not be saved back in the queue, to be tried at the next save. */
export async function retrySetAsideWritesAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  try {
    await requeueSetAside();
  } catch {
    return fail("Could not reach the queue. Try again in a moment.");
  }
  // The queue lives in Redis, so there is no database transaction to share: audited after, like the cache clear.
  await auditSafe({
    action: "database.outbox.requeued",
    actor: { id: authz.user.id, email: authz.user.email },
    entityType: "Setting",
    entityId: "database.limits",
  });
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done("The set-aside writes are back in the queue.");
}

/** Blog, SEO and shared guidance (Blog writer). The chatbot's text is carried forward unchanged. */
export async function updateBlogGuidanceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const text = (name: string) => String(formData.get(name) ?? "").replace(/\r\n/g, "\n").trim();
  const current = await getSetting("ai.context");
  const parsed = aiContextSchema.safeParse({ ...current, global: text("global"), blog: text("blog"), seo: text("seo") });
  if (!parsed.success) return fail("Could not save the AI guidance.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("ai.context", parsed.data, authz.user);
  revalidatePath(BLOG_WRITER_PATH);
  return done("AI guidance saved. New AI requests use it now.");
}

/** The chatbot's guidance (Chatbot settings). Everything else in the stored context is carried forward unchanged. */
export async function updateChatbotGuidanceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const current = await getSetting("ai.context");
  const parsed = aiContextSchema.safeParse({ ...current, chatbot: String(formData.get("chatbot") ?? "").replace(/\r\n/g, "\n").trim() });
  if (!parsed.success) return fail("Could not save the chatbot guidance.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("ai.context", parsed.data, authz.user);
  revalidatePath(CHATBOT_SETTINGS_PATH);
  return done("AI guidance saved. New AI requests use it now.");
}

/**
 * The keys the settings screen may reset, and what each needs beyond
 * manageSettings: the same permissions that edit it. Anything else (the seed
 * version, llms.txt, developer masking) is never reset from here.
 */
const RESET_REQUIRES: Partial<Record<SettingKey, readonly Permission[]>> = {
  features: ["manageChatbotTraining"],
  maintenance: [],
  "security.ipAllowlist": ["manageIpAllowlist"],
  "chatbot.config": ["manageChatbot", "manageChatbotTraining"],
  "email.routing": [],
  "ai.context": [],
  "database.limits": [],
};

export async function resetSettingAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);

  const key = String(formData.get("key") ?? "");
  const extra = RESET_REQUIRES[key as SettingKey];
  if (!extra) return fail("Unknown setting key.");
  if (!extra.every((permission) => hasPermission(authz.user, permission))) return fail("You do not have permission to do that.");

  const settingKey = key as SettingKey;
  const schema = getSettingSchema(settingKey);
  const defaultValue = schema.parse({});

  await updateSetting(settingKey, defaultValue, authz.user);
  // The stored chatbot flags decide the public widget until the chatbot switch is saved.
  if (settingKey === "features" || settingKey === "chatbot.config") await invalidate(forAiAvailability());
  if (settingKey === "database.limits") forgetNeonState();
  revalidatePath(ADMIN_SETTINGS_PATH);
  revalidatePath(BLOG_WRITER_PATH);
  revalidatePath(CHATBOT_SETTINGS_PATH);
  return done("Reset to defaults.");
}

/** Invalidates every cache tag and repairs the KV mirror. */
export async function clearCacheAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("clearSystemCache");
  if (!authz.ok) return fail(authz.error);

  await clearAllCaches();
  await auditSafe({
    action: "cache.cleared",
    actor: { id: authz.user.id, email: authz.user.email },
    entityType: "Setting",
  });
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done("Cache cleared.");
}

const CRON_JOBS = ["blog-publish", "session-cleanup", "sign-in-links", "audit-prune"] as const;
type CronJobName = (typeof CRON_JOBS)[number];

function isCronJobName(value: string): value is CronJobName {
  return (CRON_JOBS as readonly string[]).includes(value);
}

/**
 * Runs one cron job on demand from the settings screen. blog-publish,
 * session-cleanup and sign-in-links need manageCron (MANAGER holds this by default);
 * audit-prune deletes audit rows and needs manageSettings as well (DEVELOPER only).
 */
export async function runCronJobAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const job = String(formData.get("job") ?? "");
  if (!isCronJobName(job)) return fail("Unknown job.");

  const authz = await authorizeAction("manageCron");
  if (!authz.ok) return fail(authz.error);
  if (job === "audit-prune" && !hasPermission(authz.user, "manageSettings")) return fail("You do not have permission to do that.");

  const result =
    job === "blog-publish"
      ? await blogPublishJob()
      : job === "session-cleanup"
        ? await sessionCleanupJob()
        : job === "sign-in-links"
          ? await signInLinkRenewJob()
          : await housekeepingPruneJob();

  if (result.error) return fail(`${job} failed: ${result.error}`);

  // The job already ran; an audit failure must not report it as failed.
  await auditSafe({
    action: "cron.ran",
    actor: { id: authz.user.id, email: authz.user.email },
    entityType: "CronJob",
    entityId: job,
    meta: { job, result },
  });

  revalidatePath(ADMIN_SETTINGS_PATH);
  if ("sent" in result) return done(`${job} ran: ${countText(result.sent, "sign-in link")} emailed.`);
  const count = "published" in result ? result.published : "deleted" in result ? result.deleted : 0;
  return done(`${job} ran: ${countText(count, "row")} affected.`);
}

/**
 * Passwordless passkey sign-in changes how every account can sign in, so only
 * a DEVELOPER may switch it. The change is audited by updateSetting.
 */
export async function updatePasskeySignInAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await authorizeAction("manageSettings");
  if (!authz.ok) return fail(authz.error);
  if (authz.user.role !== SUPER_ROLE) return fail("You do not have permission to do that.");

  const enabled = checkbox(formData, "enabled");
  await updateSetting("security.passkeySignIn", { enabled }, authz.user);
  revalidatePath(ADMIN_SETTINGS_PATH);
  return done(enabled ? "Passkey sign-in is on." : "Passkey sign-in is off.");
}

import "server-only";

import { MAX_RECIPIENTS } from "@sahan-sac/email-kit/guards";

import { audit } from "@/lib/admin/audit";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { roleCan } from "@/lib/auth/rbac";
import { getRoleCatalog } from "@/lib/auth/roles";
import { repos, withTx } from "@/lib/data";
import { sendEmail } from "@/lib/email";
import { topicReady } from "@/lib/email/templates";
import { log } from "@/lib/log";
import { getSettingSchema } from "@/lib/settings/schema";
import { absoluteUrl, liveSiteUrl } from "@/lib/site-url";

import { runTopicStep, startTopic } from "./core";
import { topicStepDeps } from "./deps";
import { notifyReady } from "./notify";
import { qstashConfig, sendStep, startStepDirectly } from "./qstash";
import type { DailyDeps, StartOutcome, StepDeps, StepMessage } from "./schedule";

class TopicTaken extends Error {}

async function send(message: StepMessage): Promise<void> {
  const config = qstashConfig(process.env);
  if (!config) throw new Error("QStash is not configured");
  const origin = await liveSiteUrl();
  try {
    await sendStep(message, origin, config);
  } catch (error) {
    log.warn("QStash did not take a topic step, starting it directly", { topicId: message.topicId, step: message.step, error: String(error) });
    await startStepDirectly(message, origin, config.cronSecret);
  }
}

/** The day's row and the start are one transaction: a topic that cannot start gives the day back. */
async function start(topicId: string, day: Date, now: Date): Promise<StartOutcome> {
  try {
    return await withTx(async (tx) => {
      if (!(await tx.blogTopics.claimDay(day, topicId))) return "day_taken";
      if (!(await startTopic(topicId, tx, { from: ["waiting"], now }))) throw new TopicTaken();
      await audit({ action: "blogTopic.started", actor: null, entityType: "BlogTopic", entityId: topicId, meta: { schedule: true } }, tx);
      return "started";
    });
  } catch (error) {
    if (error instanceof TopicTaken) return "topic_taken";
    throw error;
  }
}

export function dailyDeps(now: Date): DailyDeps {
  return {
    now,
    configured: qstashConfig(process.env) !== null,
    enabled: async () => {
      const row = await repos.settings.find("blog.queue");
      return getSettingSchema("blog.queue").parse(row?.value ?? {}).enabled;
    },
    aiAvailable: async () => blogAvailable(await loadAiRuntime("blog")),
    lastScheduled: () => repos.blogTopics.lastScheduled(),
    firstWaiting: () => repos.blogTopics.firstWaiting(),
    start: (topicId, day) => start(topicId, day, now),
    fail: (topicId, error) => repos.blogTopics.fail(topicId, error),
    send,
  };
}

async function sendReady(recipients: string[], topicId: string, postId: string): Promise<boolean> {
  const topic = await repos.blogTopics.find(topicId);
  const template = topicReady({ title: topic?.title ?? "A topic", url: await absoluteUrl(`/admin/blog/${postId}`) });
  let sent = false;
  // One message carries at most MAX_RECIPIENTS addresses.
  for (let from = 0; from < recipients.length; from += MAX_RECIPIENTS) {
    // The email kit has no category for editorial mail; "security" is what the other operational mail uses.
    const result = await sendEmail({ to: recipients.slice(from, from + MAX_RECIPIENTS), ...template, category: "security" });
    sent ||= result.ok;
  }
  return sent;
}

export function stepDeps(): StepDeps {
  return {
    run: (topicId) => runTopicStep(topicId, null, topicStepDeps()),
    fail: (topicId, error) => repos.blogTopics.fail(topicId, error),
    send,
    notifyReady: (topicId, postId) =>
      notifyReady(topicId, {
        roles: async () => (await getRoleCatalog()).names,
        roleCan,
        emailsOf: (role) => repos.users.activeEmailsByRole(role),
        claim: (key) => repos.healthState.claim(key, new Date()),
        release: (key) => repos.healthState.release(key),
        send: (recipients) => sendReady(recipients, topicId, postId),
      }),
  };
}

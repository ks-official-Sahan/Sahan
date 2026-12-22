import "server-only";

import { audit } from "@/lib/admin/audit";
import { kv } from "@/lib/cache/redis";
import { proposeDeps } from "@/lib/chatbot/improve/deps";
import { proposeAnswer, type ProposeDeps } from "@/lib/chatbot/improve/propose";
import { aiUsesNow } from "@/lib/chatbot/improve/switches";
import { weeklyDrafts, type WeeklyResult } from "@/lib/chatbot/improve/weekly";
import { repos, withTx } from "@/lib/data";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { absoluteUrl } from "@/lib/site-url";

// The weekly Draft answers job (#180). A claim in the key-value store keeps a
// second delivery of the same week from drafting the next groups and mailing
// again. Without the store the run goes on: the database still stops copies.

const CLAIM = "chatbot:weekly-drafts";
const RUNNING_SECONDS = 90;
const DONE_SECONDS = 6 * 60 * 60;

export type DraftAnswersJobResult = Partial<WeeklyResult> & { ok: boolean; error?: string };

/** One email per run, with numbers only: a question may still hold something private. */
async function announce({ created, returned }: WeeklyResult): Promise<void> {
  const total = created + returned;
  if (total === 0) return;
  try {
    const to = getEnv().RESEND_RECIPIENT_EMAILS ?? [];
    if (to.length === 0) return log.warn("weekly drafts: no RESEND_RECIPIENT_EMAILS set");
    const link = await absoluteUrl("/admin/chatbot/improvements");
    const ready = `${total} new draft answer${total === 1 ? " is" : "s are"} waiting for review.`;
    const note = "The chatbot uses none of them until someone approves it.";
    const sent = await sendEmail({ to, subject: ready, text: `${ready} ${note}\n\n${link}`, html: `<p>${ready} ${note}</p><p><a href="${link}">Review draft answers</a></p>`, category: "security" });
    if (!sent.ok) log.warn("weekly drafts: email not sent");
  } catch (error) {
    log.warn("weekly drafts: email not sent", { error: error instanceof Error ? error.name : "unknown" });
  }
}

export async function draftAnswersJob(): Promise<DraftAnswersJobResult> {
  let claimed = false;
  const release = () => (claimed ? kv.del(CLAIM).catch(() => undefined) : undefined);
  try {
    // Before anything else, and again inside the run.
    if (!(await aiUsesNow()).weeklyDrafts) return { ok: true, enabled: false };
    claimed = Boolean(await kv.set(CLAIM, "1", { nx: true, ttlSeconds: RUNNING_SECONDS }).catch(() => true));
    if (!claimed) return { ok: true, enabled: true };

    let deps: Promise<ProposeDeps> | undefined;
    const result = await weeklyDrafts({
      enabled: async () => (await aiUsesNow()).weeklyDrafts,
      repos,
      withTx,
      audit,
      propose: async (question, deadlineMs) => proposeAnswer(question, await (deps ??= proposeDeps()), deadlineMs),
    });
    await announce(result);
    // Retried only when nothing was drafted, so one week never sends two emails.
    const ok = result.failed === 0 || result.created + result.returned > 0;
    if (ok) await kv.set(CLAIM, "1", { ttlSeconds: DONE_SECONDS }).catch(() => undefined);
    else await release();
    return { ok, ...result, ...(ok ? {} : { error: "no AI provider gave a usable reply" }) };
  } catch (error) {
    // The name only: a database error can quote a visitor's words.
    const name = error instanceof Error ? error.name : "unknown";
    log.error("weekly drafts failed", { error: name });
    await release();
    return { ok: false, error: name };
  }
}

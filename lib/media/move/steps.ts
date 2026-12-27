import "server-only";

import { after } from "next/server";
import { z } from "zod";

import { callDirectly, queueConfig, sendMessage } from "@/lib/cron/queue";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { liveSiteUrl } from "@/lib/site-url";

import { cleanUp, runMove, type RunOutcome } from "./core";
import { moveDeps } from "./deps";

// The background work of a move: each run lasts under 60 s and asks for the
// next one. A message without a move is the sweep: it starts what stopped and
// deletes copies whose time is up. A lost message is made good by the sweep
// (once a day) and by the page that shows the move.

export const MOVE_STEP_PATH = "/api/cron/media-moves/step";
export const moveMessageSchema = z.object({ moveId: z.string().min(1).max(64).optional() });
export type MoveMessage = z.infer<typeof moveMessageSchema>;

/** Longer than a claim (core.ts), so a run that still works is not doubled. */
const STALLED_MS = 2 * 60_000;
const CLEAN_FOR_MS = 25_000;

/** Asks for one run. Without QStash it runs after the current response. Never throws. */
export async function kick(message: MoveMessage): Promise<void> {
  try {
    const config = queueConfig(process.env);
    if (!config) {
      after(() => runMoveMessage(message).catch((error: unknown) => log.error("media move run failed", { ...message, error: String(error) })));
      return;
    }
    const origin = await liveSiteUrl();
    try {
      await sendMessage({ path: MOVE_STEP_PATH, body: message, retries: 2 }, origin, config);
    } catch (error) {
      log.warn("QStash did not take a media move, starting it directly", { ...message, error: String(error) });
      await callDirectly({ path: MOVE_STEP_PATH, body: message }, origin, config.cronSecret);
    }
  } catch (error) {
    log.error("media move not started; the daily job tries again", { ...message, error: String(error) });
  }
}

/** Starts again the moves nothing works on, all or only one of them. */
export async function reviveStalled(only?: string): Promise<void> {
  const ids = await repos.mediaMoves.stalled(new Date(Date.now() - STALLED_MS));
  await Promise.all(ids.filter((id) => !only || id === only).map((moveId) => kick({ moveId })));
}

export async function runMoveMessage({ moveId }: MoveMessage): Promise<RunOutcome> {
  const deps = moveDeps();
  if (moveId) {
    const outcome = await runMove(moveId, deps);
    if (outcome === "more") await kick({ moveId });
    return outcome;
  }
  if (await deps.resting()) return "resting";
  await reviveStalled();
  const deadline = Date.now() + CLEAN_FOR_MS;
  await cleanUp(deadline, deps);
  // Ends: every copy it takes is deleted or put off for a day.
  if (Date.now() < deadline) return "finished";
  await kick({});
  return "more";
}

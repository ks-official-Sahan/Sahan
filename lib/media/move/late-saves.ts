import "server-only";

import { repos } from "@/lib/data";
import { log } from "@/lib/log";

import { correctAddresses } from "../addresses/match";

/** An editor left open longer than this may save an address whose old copy is gone. */
const REMEMBER_MS = 30 * 86_400_000;
/** One round follows one move. Ends at the address a file has now; the limit only stops an endless loop. */
const MAX_ROUNDS = 50;

/**
 * What an editor opened before a move sends, with the address each file has
 * now. Run it on the raw input, before validation. It never stops a save: the
 * clean-up corrects what is missed here before it deletes the old copy.
 */
export async function correctLateSave<T>(input: T): Promise<T> {
  let value = input;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const text = JSON.stringify(value);
      if (!text?.includes("://")) break;
      const next = correctAddresses(value, await repos.mediaMoves.corrections(text, new Date(Date.now() - REMEMBER_MS)));
      if (next === value) break;
      value = next;
    }
  } catch (error) {
    log.warn("late save not checked for moved files", { error: error instanceof Error ? error.name : "unknown" });
  }
  return value;
}

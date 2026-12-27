import "server-only";

import { revalidatePath } from "next/cache";

import { audit } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { TAGS } from "@/lib/cache/tags";
import { syncKnowledge } from "@/lib/chatbot/knowledge/sync";
import { getDefinition } from "@/lib/cms/registry";
import { repos, withTx } from "@/lib/data";
import type { ChangedEntity } from "@/lib/data/media-moves";
import { log } from "@/lib/log";
import { forgetKept } from "@/lib/neon/kept";
import { databaseOnHold, databaseResting } from "@/lib/neon/rest";

import { fileStore } from "../files";
import { holdAccount } from "../hold";
import { accountFetch } from "../registry";
import { chosenAccount, cloudinaryFor, findAccount, forgetUsage, markFull, providerOf } from "../storage";
import { moveFiles } from "./copy";
import type { MoveDeps } from "./core";
import { changedKnowledge, planFor } from "./refresh";

/** The search for an address reads all content, so a switch may take longer than the default 5 s. */
const TX = { timeout: 20_000, maxWait: 5_000 };
/** The same, inside what is left of the request. */
const within = (budgetMs = Infinity) => ({ maxWait: Math.min(TX.maxWait, Math.max(1_000, budgetMs * 0.3)), timeout: Math.min(TX.timeout, Math.max(1_000, budgetMs * 0.7)) });

const REFUSED = {
  "read-only": "is read-only",
  full: "is full",
  "over-cap": "has no room under its cap",
  "not-available": "takes no new files. Check that it is set up, tested and not read-only",
} as const;

/** The account when it can take this many bytes, or why not. */
export async function roomOn(id: string, bytes: number): ReturnType<MoveDeps["target"]> {
  const chosen = await chosenAccount(id, bytes);
  return "account" in chosen ? chosen : { refused: `${id} ${REFUSED[chosen.refused]}.` };
}

/** Scheduled work waits while the database rests or keeps its last reserve for the owner. */
export const movesRest = async () => (await databaseResting("jobs")) || (await databaseOnHold());

async function refresh(changed: ChangedEntity[]): Promise<void> {
  try {
    forgetUsage();
    if (changed.some(({ entity }) => entity === "MediaAsset")) await forgetKept(TAGS.mediaLinks);
    const plan = planFor(changed, (page, section) => getDefinition(page, section)?.consumers);
    if (plan.tags.length + plan.paths.length > 0) await invalidate(plan);
    // With the route group: a "layout" path matches the route files, not the URL.
    revalidatePath("/admin/(panel)", "layout");
  } catch (error) {
    log.error("pages not refreshed after a file moved", { error: error instanceof Error ? error.name : "unknown" });
  }
}

export function moveDeps(): MoveDeps {
  return {
    moves: repos.mediaMoves,
    async transaction(fn, budgetMs) {
      const result = await withTx(
        (tx) =>
          fn({
            moves: tx.mediaMoves,
            hold: (account) => holdAccount(tx, account),
            async replace(from, to) {
              const changed = await tx.mediaMoves.replaceAddress(from, to);
              for (const [kind, ids] of changedKnowledge(changed)) await syncKnowledge(tx, kind, ids);
              return changed;
            },
            isUsed: (file) => tx.mediaMoves.isAddressUsed(file),
            audit: async (event) => {
              await audit(event, tx);
            },
          }),
        within(budgetMs)
      );
      // The next file is measured against the room this one left.
      forgetUsage();
      return result;
    },
    files: moveFiles({ fetchFor: (account) => accountFetch(account), cloudinaryFor, remove: ({ account, publicId, resourceType }) => fileStore(account).remove(publicId, resourceType) }),
    account: findAccount,
    target: roomOn,
    providerOf,
    markFull: (account) => markFull(account),
    refresh,
    resting: movesRest,
    now: Date.now,
    onProblem: (info) => log.warn("media move", info),
  };
}

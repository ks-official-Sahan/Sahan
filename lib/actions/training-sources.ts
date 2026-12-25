"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { audit, auditMany } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { forTraining } from "@/lib/cache/plan";
import { TAGS } from "@/lib/cache/tags";
import { knowledgeRebuildJob } from "@/lib/chatbot/knowledge/job";
import { KNOWLEDGE_TX_TIMEOUT_MS, loadExternal, realDeps, rebuildKnowledge, type ExternalData } from "@/lib/chatbot/knowledge/sync";
import { isChoosableKind, type ChoosableKind } from "@/lib/chatbot/knowledge/tags";
import { setTrainingSources, type TrainingChange } from "@/lib/chatbot/knowledge/training";
import { withTx } from "@/lib/data";
import { log } from "@/lib/log";

const MAX_BULK = 100;
const MAX_ID = 200;

/** The admin list that shows each kind's tag. */
const LIST_PATH: Record<ChoosableKind, string> = {
  page: "/admin/content",
  work: "/admin/works/projects",
  experience: "/admin/works/experience",
  service: "/admin/works/services",
  skill: "/admin/works/skills",
  repository: "/admin/api-clients",
  package: "/admin/api-clients",
  post: "/admin/blog",
  feedback: "/admin/feedback",
};

/** One `id`, or `ids` as a JSON list from a bulk bar. */
function parseIds(formData: FormData): string[] | null {
  let ids: unknown = [formData.get("id")];
  if (formData.has("ids")) {
    try {
      ids = JSON.parse(String(formData.get("ids")));
    } catch {
      return null;
    }
  }
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BULK) return null;
  return ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= MAX_ID) ? (ids as string[]) : null;
}

const items = (count: number) => (count === 1 ? "1 item" : `${count} items`);

function resultOf({ changed, refused, blocked }: TrainingChange, included: boolean): ActionState {
  if (changed.length === 0) {
    if (refused.length === 0) return done(included ? "Already used for training." : "Already left out of training.");
    return fail(included ? "Only published or public items can be used for training." : "Not in the Knowledge, so there is nothing to remove.");
  }
  return done(
    [
      included ? `${items(changed.length)} added to training.` : `${items(changed.length)} removed from training. The original is unchanged.`,
      blocked.length > 0 ? `${items(blocked.length)} blocked: the text looks like it contains a secret.` : "",
      refused.length > 0 ? `${items(refused.length)} skipped: ${included ? "not published or public" : "not in the Knowledge"}.` : "",
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export async function setTrainingSourcesAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);

  const kind = formData.get("kind");
  // A lead, a private repository or an admin note has no kind here, so no role can add one.
  if (!isChoosableKind(kind)) return fail("This can never be a Training source.");
  const choice = formData.get("included");
  if (choice !== "true" && choice !== "false") return fail("Choose add or remove.");
  const included = choice === "true";
  const refIds = parseIds(formData);
  if (!refIds) return fail(`Select between 1 and ${MAX_BULK} items.`);

  let external: ExternalData = {};
  if (included) {
    try {
      external = await loadExternal(kind);
    } catch (error) {
      log.warn("training source: original unreadable", { kind, error: error instanceof Error ? error.name : "unknown" });
      return fail(`${kind === "package" ? "npm" : "GitHub"} did not answer. Nothing changed; try again soon.`);
    }
  }

  try {
    const change = await withTx(async (tx) => {
      const result = await setTrainingSources(tx, { kind, refIds, included, userId: auth.user.id }, external);
      await auditMany(
        result.changed.map((refId) => ({
          action: included ? "chatbot.training_source.added" : "chatbot.training_source.removed",
          actor: auth.user,
          entityType: "TrainingSource",
          entityId: `${kind}:${refId}`,
          after: { kind, refId, included },
        })),
        tx
      );
      return result;
    });
    if (change.changed.length > 0) await invalidate(forTraining());
    // "layout" also covers the group pages, where services and skills carry the tag.
    revalidatePath(LIST_PATH[kind], "layout");
    revalidatePath("/admin/chatbot/knowledge");
    return resultOf(change, included);
  } catch (error) {
    // The name only: a database error message can quote the row it failed on.
    log.error("training source change failed", { kind, error: error instanceof Error ? error.name : "unknown" });
    return fail("Could not change the Training sources. Try again.");
  }
}

/** "Refresh now": the daily check at once, with fresh GitHub and npm data, then parts for Voyage. The Knowledge page sets maxDuration for it. */
export async function refreshKnowledgeAction(_previous: ActionState, _formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("manageChatbotTraining");
  if (!auth.ok) return fail(auth.error);

  await invalidate({ tags: [TAGS.githubFeed, TAGS.npmPackages], paths: [] });
  // Each kind is its own transaction, so each writes its own audit row in it.
  const { changed, error } = await knowledgeRebuildJob(() =>
    rebuildKnowledge({
      ...realDeps,
      inTx: (sync, kind) =>
        withTx(
          async (tx) => {
            const count = await sync(tx);
            if (count > 0) await audit({ action: "chatbot.knowledge.refreshed", actor: auth.user, entityType: "KnowledgePart", after: { kind, changed: count } }, tx);
            return count;
          },
          { timeout: KNOWLEDGE_TX_TIMEOUT_MS }
        ),
    })
  );
  revalidatePath("/admin/chatbot/knowledge");
  if (error) return fail(`${error}. The rest is up to date.`);
  return done(changed === 0 ? "The Knowledge was already up to date." : `${items(changed)} updated.`);
}

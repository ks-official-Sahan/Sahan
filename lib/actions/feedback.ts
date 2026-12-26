"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { auditMany } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { forFeedback } from "@/lib/cache/plan";
import { syncKnowledge } from "@/lib/chatbot/knowledge/sync";
import { repos, withTx } from "@/lib/data";
import type { FeedbackMove, FeedbackRow } from "@/lib/data/feedback";
import { normalizeAvatar, removeAvatar, storeAvatar } from "@/lib/feedback/avatar";
import { holdAccount } from "@/lib/media/hold";
import { sendApproved } from "@/lib/feedback/notify";
import { log } from "@/lib/log";

// Feedback moderation. Every action needs feedback:approve, which only the
// fixed DEVELOPER and SUPER_ADMIN roles hold (lib/auth/kit-config.ts).

const MAX_BULK = 100;
const ROLE_LINE_MAX = 160;

/** The audit view of a row: never the writer's email or IP hash. */
const view = (row: FeedbackRow) => ({ name: row.name, status: row.status, featured: row.featured, sortOrder: row.sortOrder, roleLine: row.roleLine });

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function parseIds(formData: FormData): string[] | null {
  const single = formData.get("id");
  if (typeof single === "string" && single) return [single];
  try {
    const ids: unknown = JSON.parse(String(formData.get("ids") ?? "[]"));
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BULK || ids.some((id) => typeof id !== "string")) return null;
    return [...new Set(ids as string[])];
  } catch {
    return null;
  }
}

/** The public site and every admin page that lists Feedback. */
async function refresh(ids: string[] = []): Promise<void> {
  await invalidate(forFeedback());
  revalidatePath("/admin/feedback");
  revalidatePath("/admin");
  for (const id of ids) revalidatePath(`/admin/feedback/${id}`);
}


export async function setFeedbackStatusAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const to = formData.get("status");
  if (to !== "APPROVED" && to !== "REJECTED") return fail("Choose approve or reject.");
  const ids = parseIds(formData);
  if (!ids) return fail(`Select between 1 and ${MAX_BULK} Feedback.`);

  try {
    // Only rows that actually changed come back, so a double click or a second
    // admin never sends the approval email twice.
    const changed = await withTx(async (tx) => {
      const rows = await tx.feedback.setStatus(ids, to, auth.user.id, new Date());
      await syncKnowledge(tx, "feedback", ids);
      await auditMany(
        rows.map((row) => ({
          action: to === "APPROVED" ? "feedback.approve" : "feedback.reject",
          actor: auth.user,
          entityType: "Feedback",
          entityId: row.id,
          after: view(row),
        })),
        tx,
      );
      return rows;
    });
    if (changed.length === 0) return done("Nothing to change: already done.");
    await refresh(changed.map((row) => row.id));
    if (to === "APPROVED") {
      after(() => Promise.all(changed.map((row) => sendApproved(row).catch((error) => log.error("feedback approved email failed", { id: row.id, error: errorText(error) })))));
    }
    return done(`${changed.length === 1 ? "Feedback" : `${changed.length} Feedback`} ${to === "APPROVED" ? "approved" : "rejected"}.`);
  } catch (error) {
    log.error("feedback status change failed", { error: errorText(error) });
    return fail("Could not update the Feedback. Try again.");
  }
}

export async function setFeedbackFeaturedAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("id") ?? "");
  const featured = formData.get("featured") === "true";
  try {
    const changed = await withTx(async (tx) => {
      const ok = await tx.feedback.setFeatured(id, featured);
      if (ok) await auditMany([{ action: featured ? "feedback.feature" : "feedback.unfeature", actor: auth.user, entityType: "Feedback", entityId: id }], tx);
      return ok;
    });
    if (!changed) return fail(featured ? "Only Approved Feedback can be Featured." : "It is not Featured.");
    await refresh([id]);
    return done(featured ? "Featured on the home page." : "Removed from Featured.");
  } catch (error) {
    log.error("feedback feature failed", { error: errorText(error) });
    return fail("Could not update the Feedback. Try again.");
  }
}

export async function moveFeedbackAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("id") ?? "");
  const direction = formData.get("direction");
  if (direction !== "up" && direction !== "down" && direction !== "top") return fail("Choose a direction.");
  try {
    const moved = await withTx(async (tx) => {
      const ok = await tx.feedback.move(id, direction as FeedbackMove);
      if (ok) await auditMany([{ action: "feedback.reorder", actor: auth.user, entityType: "Feedback", entityId: id, meta: { direction } }], tx);
      return ok;
    });
    if (!moved) return fail("It cannot move that way.");
    await refresh();
    return done("Order saved.");
  } catch (error) {
    log.error("feedback move failed", { error: errorText(error) });
    return fail("Could not save the order. Try again.");
  }
}

export async function updateFeedbackRoleLineAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("id") ?? "");
  const roleLine = String(formData.get("roleLine") ?? "").replace(/[\r\n]+/g, " ").trim();
  if (roleLine.length > ROLE_LINE_MAX) return { ...fail("Too long."), fieldErrors: { roleLine: `Keep it under ${ROLE_LINE_MAX} characters.` } };
  try {
    const before = await repos.feedback.get(id);
    if (!before) return fail("This Feedback no longer exists.");
    await withTx(async (tx) => {
      await tx.feedback.setRoleLine(id, roleLine || null);
      await syncKnowledge(tx, "feedback", [id]);
      await auditMany([{ action: "feedback.role-line", actor: auth.user, entityType: "Feedback", entityId: id, before: { roleLine: before.roleLine }, after: { roleLine: roleLine || null } }], tx);
    });
    await refresh([id]);
    return done("Role line saved.");
  } catch (error) {
    log.error("feedback role line failed", { error: errorText(error) });
    return fail("Could not save. Try again.");
  }
}

/** Removes the avatar, or replaces it with an uploaded one (when the writer asks). */
export async function updateFeedbackAvatarAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const id = String(formData.get("id") ?? "");
  const file = formData.get("avatar");
  const replacing = file instanceof File && file.size > 0;

  let next = null;
  if (replacing) {
    const webp = await normalizeAvatar(new Uint8Array(await file.arrayBuffer()));
    if (!webp) return { ...fail("Use a JPEG, PNG or WebP photo up to 2 MB."), fieldErrors: { avatar: "Use a JPEG, PNG or WebP photo up to 2 MB." } };
    try {
      next = await storeAvatar(webp);
    } catch (error) {
      log.error("feedback avatar store failed", { error: errorText(error) });
      return fail("The photo could not be saved. Try again.");
    }
  }
  try {
    const result = await withTx(async (tx) => {
      if (next) await holdAccount(tx, { id: next.accountId, source: next.panel ? "panel" : "environment" });
      const swapped = await tx.feedback.setAvatar(id, next);
      if (swapped) await auditMany([{ action: replacing ? "feedback.avatar-replace" : "feedback.avatar-remove", actor: auth.user, entityType: "Feedback", entityId: id }], tx);
      return swapped;
    });
    if (!result) {
      if (next) await removeAvatar(next);
      return fail("This Feedback no longer exists.");
    }
    if (result.previous) await removeAvatar(result.previous);
    await refresh([id]);
    return done(replacing ? "Photo replaced." : "Photo removed.");
  } catch (error) {
    if (next) await removeAvatar(next);
    log.error("feedback avatar update failed", { error: errorText(error) });
    return fail("Could not update the photo. Try again.");
  }
}

/** Moves Feedback to the Trash (restorable for 30 days); its avatar goes when the Trash is purged. */
export async function deleteFeedbackAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("feedback:approve");
  if (!auth.ok) return fail(auth.error);
  const ids = parseIds(formData);
  if (!ids) return fail(`Select between 1 and ${MAX_BULK} Feedback.`);
  try {
    const deleted = await withTx(async (tx) => {
      const rows = await tx.feedback.delete(ids);
      if (rows.length === 0) return rows;
      await syncKnowledge(tx, "feedback", ids);
      // Restored Feedback comes back un-Featured: its old place in the order is gone.
      await tx.trash.put(rows.map((row) => ({ entityType: "Feedback", entityId: row.id, label: `Feedback from ${row.name}`, data: { row: { ...row, featured: false } }, deletedById: auth.user.id })));
      await auditMany(rows.map((row) => ({ action: "feedback.delete", actor: auth.user, entityType: "Feedback", entityId: row.id, before: view(row) })), tx);
      return rows;
    });
    if (deleted.length === 0) return fail("None of the selected Feedback exist any more.");
    await refresh();
    revalidatePath("/admin/trash");
    return done(`${deleted.length === 1 ? "Feedback" : `${deleted.length} Feedback`} moved to the Trash.`);
  } catch (error) {
    log.error("feedback delete failed", { error: errorText(error) });
    return fail("Could not delete. Try again.");
  }
}


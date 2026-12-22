import "server-only";

import type { AuditEvent, AuditTarget } from "@/lib/admin/audit";
import type { Repos } from "@/lib/data";
import type { DraftAnswerText } from "@/lib/data/draft-answers";

import type { loadExternal, syncKnowledge } from "./knowledge/sync";
import { privateDetailIn } from "./private-details";

// Draft answers (#177): start, edit, approve, dismiss. Each change and its audit
// row commit together. Audit rows never hold the question or answer: a draft
// started from a lead may still carry something the visitor wrote, and audit
// rows outlive a deletion.

export interface DraftDeps {
  withTx: <T>(fn: (tx: Repos) => Promise<T>) => Promise<T>;
  audit: (event: AuditEvent, target: AuditTarget) => Promise<void>;
}

/** Approving also puts the new Training entry in the Knowledge. */
export interface ApproveDeps extends DraftDeps {
  loadExternal: typeof loadExternal;
  syncKnowledge: typeof syncKnowledge;
}

export interface DraftActor {
  id: string;
  email: string;
  role: string;
}

export type DraftError =
  | "lead_not_found"
  /** Someone else decided or changed it since this person opened it. */
  | "changed";

export type DraftResult = { ok: true; inquiryId: string | null } | { ok: false; error: DraftError };
export type ApproveResult = DraftResult | { ok: false; error: "private_detail"; field: keyof DraftAnswerText; found: string };

const event = (verb: string, actor: DraftActor, id: string, meta: Record<string, unknown>): AuditEvent => ({
  action: `chatbot.draft.${verb}`,
  actor,
  entityType: "DraftAnswer",
  entityId: id,
  meta,
});

/** A draft written by a person. `inquiryId` marks the lead as used; nothing is read from the lead but its existence. */
export async function startDraft(input: DraftAnswerText & { inquiryId: string | null; actor: DraftActor }, deps: DraftDeps): Promise<DraftResult> {
  const { question, answer, inquiryId, actor } = input;
  return deps.withTx(async (tx) => {
    if (inquiryId && !(await tx.inquiries.findById(inquiryId))) return { ok: false, error: "lead_not_found" };
    const origin = inquiryId ? "lead" : "person";
    const draft = await tx.draftAnswers.create({ question, answer, origin, inquiryId, createdById: actor.id });
    if (!draft) throw new Error("draft answer was not created");
    await deps.audit(event("created", actor, draft.id, { origin }), tx);
    return { ok: true, inquiryId };
  });
}

export async function editDraft(input: DraftAnswerText & { id: string; updatedAt: Date; actor: DraftActor }, deps: DraftDeps): Promise<DraftResult> {
  const { id, question, answer, updatedAt, actor } = input;
  return deps.withTx(async (tx) => {
    if (!(await tx.draftAnswers.edit(id, { question, answer }, updatedAt))) return { ok: false, error: "changed" };
    await deps.audit(event("edited", actor, id, {}), tx);
    return { ok: true, inquiryId: null };
  });
}

/**
 * Makes the text on the approver's screen a Training entry. The check runs on
 * exactly that text, so a draft from any origin passes through it.
 */
export async function approveDraft(input: DraftAnswerText & { id: string; updatedAt: Date; actor: DraftActor }, deps: ApproveDeps): Promise<ApproveResult> {
  const { id, question, answer, updatedAt, actor } = input;
  for (const field of ["question", "answer"] as const) {
    const found = privateDetailIn(input[field]);
    if (found) return { ok: false, error: "private_detail", field, found };
  }
  const external = await deps.loadExternal("training");
  return deps.withTx(async (tx) => {
    // First, so the loser of two simultaneous approvals stops before it creates anything.
    const draft = await tx.draftAnswers.approve(id, { question, answer }, updatedAt, actor.id);
    if (!draft) return { ok: false, error: "changed" };
    const entry = await tx.chatTraining.create({ category: "FAQ", question, answer, priority: 0, isActive: true, createdById: actor.id });
    await tx.draftAnswers.linkTrainingEntry(id, entry.id);
    await deps.syncKnowledge(tx, "training", [entry.id], external);
    await deps.audit(event("approved", actor, id, { origin: draft.origin, trainingEntryId: entry.id }), tx);
    return { ok: true, inquiryId: draft.inquiryId };
  });
}

export async function dismissDraft(input: { id: string; actor: DraftActor }, deps: DraftDeps): Promise<DraftResult> {
  return deps.withTx(async (tx) => {
    const draft = await tx.draftAnswers.dismiss(input.id, input.actor.id);
    if (!draft) return { ok: false, error: "changed" };
    await deps.audit(event("dismissed", input.actor, input.id, { origin: draft.origin, askCount: draft.askCount }), tx);
    return { ok: true, inquiryId: draft.inquiryId };
  });
}

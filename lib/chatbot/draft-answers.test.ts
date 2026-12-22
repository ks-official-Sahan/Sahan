import assert from "node:assert/strict";
import { test } from "node:test";

import type { AuditEvent } from "@/lib/admin/audit";
import type { DraftAnswerRow } from "@/lib/data/draft-answers";

import { approveDraft, dismissDraft, editDraft, startDraft, type ApproveDeps } from "./draft-answers";

const actor = { id: "u1", email: "dev@example.com", role: "DEVELOPER" };
const opened = new Date("2026-12-23T10:00:00.000Z");
const text = { question: "How long does a small site take?", answer: "Two to three weeks." };
const LEAD_TEXT = "Private words from the visitor";

const draft = (over: Partial<DraftAnswerRow> = {}): DraftAnswerRow => ({
  id: "d1",
  ...text,
  origin: "lead",
  state: "waiting",
  inquiryId: "lead1",
  groupKey: null,
  askCount: 0,
  dismissedCount: null,
  trainingEntryId: null,
  createdById: "u1",
  decidedById: null,
  decidedAt: null,
  createdAt: opened,
  updatedAt: opened,
  ...over,
});

function fake(row: DraftAnswerRow | null) {
  const audits: AuditEvent[] = [];
  const entries: Array<Record<string, unknown>> = [];
  const created: Array<Record<string, unknown>> = [];
  const synced: Array<{ kind: string; refIds?: readonly string[] }> = [];
  let transactions = 0;
  const waiting = (id: string, updatedAt?: Date) =>
    row?.id === id && row.state === "waiting" && (!updatedAt || +row.updatedAt === +updatedAt) ? row : null;
  const tx = {
    inquiries: { findById: async (id: string) => (id === "lead1" ? { id, name: "Nimal", email: "nimal@example.lk", message: LEAD_TEXT } : null) },
    draftAnswers: {
      create: async (input: Record<string, unknown>) => {
        created.push(input);
        return draft({ ...input, id: "new" });
      },
      edit: async (id: string, next: typeof text, updatedAt: Date) => Boolean(waiting(id, updatedAt) && Object.assign(row!, next)),
      approve: async (id: string, next: typeof text, updatedAt: Date) => waiting(id, updatedAt) && Object.assign(row!, next, { state: "approved" }),
      linkTrainingEntry: async (_id: string, trainingEntryId: string) => void Object.assign(row!, { trainingEntryId }),
      dismiss: async (id: string) => waiting(id) && Object.assign(row!, { state: "dismissed", dismissedCount: row!.askCount }),
    },
    chatTraining: {
      create: async (input: Record<string, unknown>) => {
        entries.push(input);
        return { id: `t${entries.length}`, ...input };
      },
    },
  };
  const deps = {
    withTx: (fn: (client: typeof tx) => Promise<unknown>) => {
      transactions += 1;
      return fn(tx);
    },
    audit: async (entry: AuditEvent) => void audits.push(entry),
    loadExternal: async () => ({}),
    syncKnowledge: async (...[client, kind, refIds]: Parameters<ApproveDeps["syncKnowledge"]>) => {
      assert.equal(client, tx, "the Knowledge changes in the same transaction");
      synced.push({ kind, refIds });
      return 1;
    },
  } as unknown as ApproveDeps;
  return { deps, audits, entries, created, synced, transactions: () => transactions };
}

test("approving creates one active Training entry, without a link to the lead", async () => {
  const row = draft();
  const { deps, audits, entries, synced } = fake(row);
  const result = await approveDraft({ id: "d1", ...text, updatedAt: opened, actor }, deps);
  assert.deepEqual(result, { ok: true, inquiryId: "lead1" });
  assert.deepEqual(entries, [{ category: "FAQ", ...text, priority: 0, isActive: true, createdById: "u1" }]);
  assert.equal(row.trainingEntryId, "t1");
  assert.deepEqual(synced, [{ kind: "training", refIds: ["t1"] }]);
  assert.deepEqual(audits.map((entry) => entry.action), ["chatbot.draft.approved"]);
});

test("two people approving together create one entry and one audit row", async () => {
  const { deps, audits, entries, synced } = fake(draft());
  const input = { id: "d1", ...text, updatedAt: opened, actor };
  const results = await Promise.all([approveDraft(input, deps), approveDraft({ ...input, actor: { ...actor, id: "u2" } }, deps)]);
  assert.deepEqual(results.map((result) => result.ok).sort(), [false, true]);
  assert.equal(entries.length, 1);
  assert.equal(synced.length, 1);
  assert.equal(audits.length, 1);
});

test("a private detail stops approval before anything is written, whatever the origin", async () => {
  for (const origin of ["person", "lead", "questions"]) {
    const row = draft({ origin });
    const fakes = fake(row);
    const result = await approveDraft({ id: "d1", ...text, answer: "Write to nimal@example.lk.", updatedAt: opened, actor }, fakes.deps);
    assert.deepEqual(result, { ok: false, error: "private_detail", field: "answer", found: "an email address" });
    assert.equal(fakes.transactions(), 0);
    assert.equal(row.state, "waiting");
  }
});

test("a draft changed since it was opened is neither approved nor overwritten", async () => {
  const { deps, audits, entries } = fake(draft({ updatedAt: new Date("2026-12-23T11:00:00.000Z") }));
  const input = { id: "d1", ...text, updatedAt: opened, actor };
  assert.deepEqual(await approveDraft(input, deps), { ok: false, error: "changed" });
  assert.deepEqual(await editDraft(input, deps), { ok: false, error: "changed" });
  assert.equal(entries.length + audits.length, 0);
});

test("a draft from a lead stores only what the person wrote", async () => {
  const { deps, created, audits } = fake(null);
  assert.deepEqual(await startDraft({ question: text.question, answer: "", inquiryId: "lead1", actor }, deps), { ok: true, inquiryId: "lead1" });
  assert.deepEqual(created, [{ question: text.question, answer: "", origin: "lead", inquiryId: "lead1", createdById: "u1" }]);
  assert.deepEqual(audits[0].meta, { origin: "lead" });
});

test("a missing lead starts nothing", async () => {
  const { deps, created, audits } = fake(null);
  assert.deepEqual(await startDraft({ ...text, inquiryId: "gone", actor }, deps), { ok: false, error: "lead_not_found" });
  assert.equal(created.length + audits.length, 0);
});

test("dismissing keeps the ask count and creates no entry", async () => {
  const row = draft({ origin: "questions", inquiryId: null, askCount: 7 });
  const { deps, entries } = fake(row);
  assert.deepEqual(await dismissDraft({ id: "d1", actor }, deps), { ok: true, inquiryId: null });
  assert.equal(row.dismissedCount, 7);
  assert.equal(entries.length, 0);
  assert.deepEqual(await dismissDraft({ id: "d1", actor }, deps), { ok: false, error: "changed" });
});

test("no audit row holds the draft's text or the lead's", async () => {
  const { deps, audits } = fake(draft());
  await startDraft({ ...text, inquiryId: "lead1", actor }, deps);
  await editDraft({ id: "d1", ...text, updatedAt: opened, actor }, deps);
  await approveDraft({ id: "d1", ...text, updatedAt: opened, actor }, deps);
  assert.equal(audits.length, 3);
  const stored = JSON.stringify(audits);
  for (const secret of [text.question, text.answer, LEAD_TEXT, "Nimal", "nimal@example.lk", "lead1"]) assert.ok(!stored.includes(secret), secret);
});

import "server-only";

import type { AuditEvent, AuditTarget } from "@/lib/admin/audit";
import type { Repos } from "@/lib/data";

import { groupKeyOf, groupQuestions, mayReturn, peopleIn, type AskedQuestion, type QuestionGroup } from "./groups";
import type { Proposal } from "./propose";
import { publicWords, redactQuestion } from "./redact";

// The weekly run (#180): unanswered and badly rated questions become Draft
// answers that wait for a person. A reply is claimed (reviewedAt) in the same
// transaction as the draft it leads to, so a repeated or doubled run finds
// nothing to add. A group the AI failed on, or past the limit, stays for the next run.

/** Newest first, and grouped in memory. Past this many waiting replies the oldest are left out. */
export const READ_LIMIT = 2000;
export const GROUPS_PER_RUN = 6;
/** Groups with a draft that are compared with. An older one is still found by its exact key. */
const KNOWN_LIMIT = 1000;
const BUDGET_MS = 45_000;
const CALL_MS = 10_000;

export interface WeeklyDeps {
  /** The switch and the privacy approval, read now. */
  enabled: () => Promise<boolean>;
  repos: Pick<Repos, "chat" | "draftAnswers"> & { knowledge: Pick<Repos["knowledge"], "all"> };
  withTx: <T>(fn: (tx: Repos) => Promise<T>) => Promise<T>;
  audit: (event: AuditEvent, target: AuditTarget) => Promise<void>;
  propose: (question: string, deadlineMs: number) => Promise<Proposal>;
  now?: () => number;
}

export interface WeeklyResult {
  enabled: boolean;
  created: number;
  /** Dismissed groups that many more people asked about. */
  returned: number;
  /** Groups left for the next run because the AI gave no usable reply. */
  failed: number;
}

/** `answer` null only counts the questions; it never opens or creates a draft. */
async function save(group: QuestionGroup, known: boolean, answer: string | null, deps: WeeklyDeps): Promise<"created" | "returned" | "counted"> {
  return deps.withTx(async (tx) => {
    const claimed = new Set(await tx.chat.claimReviewed(group.asked.map(({ replyId }) => replyId), new Date()));
    const people = peopleIn(group.asked.filter(({ replyId }) => claimed.has(replyId)));
    // Another run took them.
    if (people === 0) return "counted";
    const record = (verb: string, id: string, askCount: number) =>
      deps.audit({ action: `chatbot.draft.${verb}`, entityType: "DraftAnswer", entityId: id, meta: { origin: "questions", askCount } }, tx);

    if (!known && answer !== null) {
      const draft = await tx.draftAnswers.create({ origin: "questions", question: group.question, answer, groupKey: group.key, askCount: people, createdById: null });
      if (draft) {
        await record("created", draft.id, people);
        return "created";
      }
    }
    const row = await tx.draftAnswers.addAsks(group.key, people);
    // Rolls the claim back, so the questions are not lost.
    if (!row) throw new Error("draft answer group not found");
    if (answer !== null && row.state === "dismissed" && mayReturn(row.askCount, row.dismissedCount)) {
      if (await tx.draftAnswers.reopen(row.id, { question: group.question, answer, askCount: row.askCount })) {
        await record("returned", row.id, row.askCount);
        return "returned";
      }
    }
    return "counted";
  });
}

export async function weeklyDrafts(deps: WeeklyDeps): Promise<WeeklyResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const result: WeeklyResult = { enabled: true, created: 0, returned: 0, failed: 0 };
  if (!(await deps.enabled())) return { ...result, enabled: false };

  const [replies, existing, parts] = await Promise.all([
    deps.repos.chat.unreviewedReplies(READ_LIMIT),
    deps.repos.draftAnswers.listGroups(KNOWN_LIMIT),
    deps.repos.knowledge.all(500),
  ]);
  const known = publicWords(parts);
  const asked: AskedQuestion[] = [];
  const unusable: string[] = [];
  for (const { id, person, question } of replies) {
    const clean = question === null ? null : redactQuestion(question, known);
    if (clean && groupKeyOf(clean)) asked.push({ replyId: id, person, question: clean });
    else unusable.push(id);
  }
  // Otherwise they would fill every later read.
  if (unusable.length) await deps.repos.chat.claimReviewed(unusable, new Date());

  const rows = new Map(existing.map((row) => [row.groupKey, row]));
  const needsDraft: QuestionGroup[] = [];
  for (const group of groupQuestions(asked, [...rows.keys()])) {
    const row = rows.get(group.key);
    if (!row || (row.state === "dismissed" && mayReturn(row.askCount + peopleIn(group.asked), row.dismissedCount))) needsDraft.push(group);
    else if (now() - started < BUDGET_MS - CALL_MS) await save(group, true, null, deps);
  }

  for (const group of needsDraft.slice(0, GROUPS_PER_RUN)) {
    if (now() - started > BUDGET_MS - CALL_MS) break;
    const proposal = await deps.propose(group.question, CALL_MS);
    if (!proposal.ok) {
      result.failed += 1;
      continue;
    }
    const saved = await save(group, rows.has(group.key), proposal.answer, deps);
    if (saved !== "counted") result[saved] += 1;
  }
  return result;
}

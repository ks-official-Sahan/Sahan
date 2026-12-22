export type DraftAnswerOrigin = "person" | "lead" | "questions";
export type DraftAnswerState = "waiting" | "approved" | "dismissed";

export interface DraftAnswerRow {
  id: string;
  question: string;
  /** Empty when nobody could answer yet. */
  answer: string;
  origin: string;
  state: string;
  /** The lead it was started from. Never copied to a Training entry. */
  inquiryId: string | null;
  groupKey: string | null;
  askCount: number;
  /** askCount when it was dismissed. */
  dismissedCount: number | null;
  trainingEntryId: string | null;
  createdById: string | null;
  decidedById: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DraftAnswerText {
  question: string;
  answer: string;
}

export type DraftAnswerGroup = Pick<DraftAnswerRow, "id" | "state" | "askCount" | "dismissedCount"> & { groupKey: string };

export interface DraftAnswerRepo {
  /** Waiting drafts: most asked first, then newest. */
  listWaiting(options: { limit: number; offset: number }): Promise<DraftAnswerRow[]>;
  find(id: string): Promise<DraftAnswerRow | null>;
  /** Drafts started from one lead, newest first. State only: the lead page never needs the text. */
  forLead(inquiryId: string): Promise<Pick<DraftAnswerRow, "id" | "state" | "createdAt">[]>;
  /** Existing drafts, in any state, of these question groups. */
  findByGroupKeys(groupKeys: string[]): Promise<DraftAnswerRow[]>;
  /** The question groups that already have a draft, in any state, newest first. */
  listGroups(limit: number): Promise<DraftAnswerGroup[]>;
  /** Adds people to a group's count and returns the new state, or null when there is no such group. An open edit form stays valid. */
  addAsks(groupKey: string, people: number): Promise<DraftAnswerGroup | null>;
  /** Null when a draft with this groupKey already exists, so a repeated run adds no copy. */
  create(
    input: DraftAnswerText & {
      origin: DraftAnswerOrigin;
      inquiryId?: string | null;
      groupKey?: string | null;
      askCount?: number;
      createdById: string | null;
    },
  ): Promise<DraftAnswerRow | null>;
  /** False when it is no longer waiting or changed since `updatedAt`. */
  edit(id: string, text: DraftAnswerText, updatedAt: Date): Promise<boolean>;
  /**
   * Waiting to approved, with the text that was approved. Only one of two
   * simultaneous calls gets the row; null means it was decided or changed since
   * `updatedAt`. Call it inside the transaction that creates the Training entry.
   */
  approve(id: string, text: DraftAnswerText, updatedAt: Date, decidedById: string): Promise<DraftAnswerRow | null>;
  linkTrainingEntry(id: string, trainingEntryId: string): Promise<void>;
  /** Waiting to dismissed, keeping askCount in dismissedCount. Null when it was already decided. Needs a transaction. */
  dismiss(id: string, decidedById: string): Promise<DraftAnswerRow | null>;
  /** Dismissed to waiting, for a group many more people asked about. False when it is not dismissed. */
  reopen(id: string, input: DraftAnswerText & { askCount: number }): Promise<boolean>;
}

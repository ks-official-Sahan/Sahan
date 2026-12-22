export interface ChatTestQuestionRow {
  id: string;
  question: string;
  /** { answer, sources, model, search, ms }; read it with readLastResult (lib/chatbot/playground.ts). */
  lastResult: unknown;
  lastRunAt: Date | null;
}

/** The questions the team saved for the Playground. */
export interface ChatTestQuestionRepo {
  /** In the order they were added. */
  list(): Promise<ChatTestQuestionRow[]>;
  count(): Promise<number>;
  find(id: string): Promise<ChatTestQuestionRow | null>;
  create(input: { question: string; createdById: string }): Promise<ChatTestQuestionRow>;
  /** Replaces the last result. False when the question was deleted meanwhile. */
  saveResult(id: string, result: object): Promise<boolean>;
  /** False when it did not exist. */
  delete(id: string): Promise<boolean>;
}

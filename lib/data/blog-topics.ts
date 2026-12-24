import type { WritingLength, WritingTone } from "@sahan-sac/blog-kit/outline";
import type { PostSourceRef } from "@sahan-sac/blog-kit/sources";

/** "ready" is shown as "draft ready". */
export const TOPIC_STATES = ["waiting", "writing", "ready", "failed"] as const;
export type TopicState = (typeof TOPIC_STATES)[number];

export interface TopicInput {
  title: string;
  notes: string;
  /** Public Post sources only; refused before they are stored and filtered again before they are read. */
  sources: PostSourceRef[];
  length: WritingLength;
  tone: WritingTone;
}

export interface BlogTopicRow extends TopicInput {
  id: string;
  position: number;
  state: TopicState;
  /** Why it failed. */
  error: string | null;
  /** The draft it became. */
  postId: string | null;
  startedAt: Date | null;
  createdById: string | null;
  /** Its writing session, once the first step ran. */
  sessionId: string | null;
  sectionsDone: number;
  sectionsTotal: number;
}

/** The Topic queue. A topic moves waiting -> writing -> ready or failed, and failed -> writing on a retry. */
export interface BlogTopicRepo {
  /** In queue order. `postId` is null when the draft was deleted since. */
  list(): Promise<BlogTopicRow[]>;
  find(id: string): Promise<BlogTopicRow | null>;
  count(): Promise<number>;
  /** The topic the daily schedule takes next; never a failed one. */
  firstWaiting(): Promise<BlogTopicRow | null>;
  /** The topic the daily schedule started last, whatever its state; null when it is gone. */
  lastScheduled(): Promise<BlogTopicRow | null>;
  /** Takes the one start of a UTC day. False when the day is taken. Inside withTx, with `start`. */
  claimDay(day: Date, topicId: string): Promise<boolean>;
  /** Adds it at the end of the queue. */
  create(input: TopicInput & { createdById: string | null }): Promise<BlogTopicRow>;
  /** Only while waiting or failed; false when it is being written, finished or gone. */
  update(id: string, input: TopicInput): Promise<boolean>;
  /** Puts it before another topic, or last with null. False when either is gone. Inside withTx. */
  move(id: string, beforeId: string | null): Promise<boolean>;
  /** Removes it with its unfinished text; a draft it became stays, with its writing session. Inside withTx. */
  delete(id: string): Promise<boolean>;
  /** One conditional UPDATE to "writing", so only one of two callers starts it. */
  start(id: string, from: readonly TopicState[], now: Date): Promise<boolean>;
  /** writing -> ready. False when another request finished it first. */
  finish(id: string, postId: string): Promise<boolean>;
  /** writing -> failed; finished sections stay. */
  fail(id: string, error: string): Promise<boolean>;
}

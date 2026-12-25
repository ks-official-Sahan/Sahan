import "server-only";

import { createHash } from "node:crypto";

import { kv, kvBackend } from "@/lib/cache/redis";
import { isDbUnavailable } from "@/lib/data";
import { databaseResting } from "@/lib/neon/rest";

// The duplicate check of a public form without the database: while it rests
// or does not answer, the first post claims a key in Redis for the length of
// the duplicate window and a repeat finds it taken.

const liveDeps = { databaseResting, kv, kvBackend };
export type DuplicateDeps = typeof liveDeps;

/** The Redis key of one post. Only a hash: the email and the message never reach the key. */
export function sentKey(form: string, ...parts: string[]): string {
  return `${form}:sent:${createHash("sha256").update(parts.join("\0")).digest("hex")}`;
}

/**
 * True when this post was already taken within the window. The caller must
 * delete `key` when it then fails to store the post, so a retry is not
 * answered as a duplicate.
 */
export async function alreadySent(key: string, windowSeconds: number, askDatabase: () => Promise<boolean>, deps: DuplicateDeps = liveDeps): Promise<boolean> {
  // Without Redis the queue writes to the database anyway, so the database is asked as well.
  if (!(await deps.databaseResting("forms")) || deps.kvBackend() !== "upstash") {
    try {
      return await askDatabase();
    } catch (error) {
      if (!isDbUnavailable(error)) throw error;
    }
  }
  // A claim that cannot be made counts as a first post: a second copy is better than a lost one.
  return !(await deps.kv.set(key, 1, { nx: true, ttlSeconds: windowSeconds }).catch(() => true));
}

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Save, Write } from "@/lib/neon/outbox";

import { recordOutcome } from "./notify";

/** One argument of a write, counted from the repository name. */
const part = (write: Write | undefined, index: number) => (write as readonly unknown[] | undefined)?.[index];

const FAILED = { ok: false, provider: null, errorClass: "x".repeat(600), attempts: [] };

test("the outcome of an email is written with the writer it was given, so it follows a queued lead", async () => {
  const writes: Write[] = [];
  const save: Save = async (...given) => (writes.push(...given), null);
  await recordOutcome(save, "lead-1", "notify", "emailStatus", { ok: true, provider: "resend", messageId: "m-1", attempts: [] });
  await recordOutcome(save, "lead-1", "auto-reply", "autoReplyStatus", FAILED);

  const events = writes.filter((write) => write[1] === "addEmailEvent").map((write) => part(write, 2) as { inquiryId: string; kind: string; ok: boolean; provider: string; error: string | null; createdAt?: Date });
  assert.deepEqual(events.map(({ inquiryId, kind, ok, provider }) => [inquiryId, kind, ok, provider]), [["lead-1", "notify", true, "resend"], ["lead-1", "auto-reply", false, "none"]]);
  // The time of the send travels with the event: the queue may store it much later.
  assert.ok(events.every((event) => event.createdAt instanceof Date));
  assert.equal(events[1]?.error?.length, 500);
  assert.deepEqual(writes.filter((write) => write[1] === "update").map((write) => [part(write, 2), part(write, 3)]), [["lead-1", { emailStatus: "SENT" }], ["lead-1", { autoReplyStatus: "FAILED" }]]);
});

test("a status that cannot be written does not fail the email that was sent", async () => {
  const save: Save = async () => Promise.reject(new Error("no database, no queue"));
  await recordOutcome(save, "lead-1", "notify", "emailStatus", FAILED);
});

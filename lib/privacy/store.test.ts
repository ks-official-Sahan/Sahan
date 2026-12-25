import assert from "node:assert/strict";
import { test } from "node:test";

import type { InquiryRow } from "@/lib/data/inquiries";
import type { CreateInquiryInput } from "@/lib/inquiries/service";
import type { Save, Write } from "@/lib/neon/outbox";

import { storePrivacyRequest, type StorePrivacyRequestDeps } from "./store";

/** One argument of a write, counted from the repository name. */
const part = (write: Write | undefined, index: number) => (write as readonly unknown[] | undefined)?.[index];

const REQUEST: CreateInquiryInput = { name: "Ada", email: "ada@example.com", topic: "Privacy request: erasure", message: "Delete my data.", source: "privacy-request", spamScore: 0 };

function fakes(database: "up" | "resting" | "down", mailed = true) {
  const stored: Write[] = [];
  const queued: Write[] = [];
  const emails: string[] = [];
  const pending: Promise<unknown>[] = [];
  // As lib/neon/outbox: "down" here is a database that does not answer with no queue to take the write.
  const save: Save = async (...writes) => {
    if (database === "down") throw new Error("Your project has exceeded the compute time quota.");
    if (database === "up") return stored.push(...writes), writes.map(() => null);
    return queued.push(...writes), null;
  };
  const deps = {
    saver: () => save,
    notifyOwner: async (inquiry: InquiryRow, write: Save) => {
      emails.push(`owner:${inquiry.email}`);
      await write(["inquiries", "update", inquiry.id, { emailStatus: "SENT" }]);
    },
    mailLeadOnly: async (lead: { email: string; message: string }) => (emails.push(`lead only:${lead.email}:${lead.message}`), mailed),
    after: (task: () => Promise<void>) => void pending.push(task()),
  } as unknown as StorePrivacyRequestDeps;
  const names = (writes: Write[]) => writes.map(([repo, method]) => `${repo}.${String(method)}`);
  return { deps, stored, queued, names, emails, settle: () => Promise.all(pending) };
}

test("a privacy request is stored as a lead and the owner is emailed", async () => {
  const f = fakes("up");
  assert.equal(await storePrivacyRequest(REQUEST, f.deps), true);
  await f.settle();
  assert.deepEqual(f.names(f.stored), ["inquiries.create", "inquiries.update"]);
  assert.deepEqual(f.emails, ["owner:ada@example.com"]);
});

test("while the database rests the request is held in the queue and the owner is still emailed", async () => {
  const f = fakes("resting");
  assert.equal(await storePrivacyRequest(REQUEST, f.deps), true);
  await f.settle();
  assert.deepEqual(f.stored, []);
  // In order: the lead, then what its email records about it.
  assert.deepEqual(f.names(f.queued), ["inquiries.create", "inquiries.update"]);
  const lead = part(f.queued[0], 2) as InquiryRow;
  assert.ok(lead.id && lead.createdAt instanceof Date);
  assert.equal(lead.source, "privacy-request");
  assert.equal(part(f.queued[1], 2), lead.id);
  assert.deepEqual(f.emails, ["owner:ada@example.com"]);
});

test("a request that neither the database nor the queue takes is emailed to the owner, or the visitor is told", async () => {
  // An erasure request dropped in silence is a compliance failure: this is its last way out.
  const f = fakes("down");
  assert.equal(await storePrivacyRequest(REQUEST, f.deps), true);
  assert.deepEqual(f.emails, ["lead only:ada@example.com:Delete my data."]);

  const g = fakes("down", false);
  assert.equal(await storePrivacyRequest(REQUEST, g.deps), false);
  assert.equal(g.emails.length, 1);
});

test("an error that is not the database being away is not papered over with an email", async () => {
  const f = fakes("up");
  const deps = { ...f.deps, saver: () => async () => Promise.reject(new Error("bug")) } as unknown as StorePrivacyRequestDeps;
  assert.equal(await storePrivacyRequest(REQUEST, deps), false);
  assert.deepEqual(f.emails, []);
});

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { NextRequest } from "next/server";

import type { InquiryRow } from "@/lib/data/inquiries";
import { parseEnv } from "@/lib/env";

import { MemoryKv } from "@/lib/cache/memory";
import type { Save, Write } from "@/lib/neon/outbox";

import { submitInquiry, type SubmitInquiryDeps } from "./submit";

const SECRET = "x".repeat(40);

/** A timing token issued ten seconds ago; a new one is refused for its first three seconds. */
function agedToken(): string {
  const json = JSON.stringify({ iat: Date.now() - 10_000, nonce: "n" });
  return `${Buffer.from(json).toString("base64url")}.${createHmac("sha256", SECRET).update(json).digest("base64url")}`;
}

function post(body: Record<string, unknown> = {}, origin = "http://localhost", extraHeaders: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/chat/contact", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", origin, ...extraHeaders },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", message: "I would like to hire you.", token: agedToken(), turnstileToken: "t", ...body }),
  });
}

const QUOTA = "Your project has exceeded the compute time quota.";

interface FakeOptions {
  limited?: string;
  turnstile?: boolean;
  duplicate?: boolean;
  /** "resting": saving the free plan. "down": every database call fails. */
  database?: "up" | "resting" | "down";
  /** False: Redis takes no queued write. */
  queue?: boolean;
}

function fakes(options: FakeOptions = {}) {
  const database = options.database ?? "up";
  /** What reached the database, and what waits in the queue, as "repo.method" in order. */
  const stored: Write[] = [];
  const queued: Write[] = [];
  const emails: string[] = [];
  const buckets: string[] = [];
  const pending: Promise<unknown>[] = [];
  let asked = 0;
  // As lib/neon/outbox: the queue while resting or down, the database otherwise; a throw when neither takes it.
  const save: Save = async (...writes) => {
    if (database === "up") return stored.push(...writes), writes.map(() => null);
    if (options.queue === false) throw new Error(QUOTA);
    return queued.push(...writes), null;
  };
  const deps = {
    getEnv: () => parseEnv({ INTERNAL_SIGNING_SECRET: SECRET }),
    limit: async (name: string) => {
      buckets.push(name);
      return { ok: name !== options.limited, resetSeconds: 60 };
    },
    checkTurnstile: async () => (options.turnstile === false ? { ok: false, reason: "refused" } : { ok: true }),
    findRecentDuplicate: async () => {
      asked += 1;
      if (database !== "up") throw new Error(QUOTA);
      return options.duplicate ? ({ id: "earlier" } as InquiryRow) : null;
    },
    saver: () => save,
    databaseResting: async () => database === "resting",
    kv: new MemoryKv(),
    kvBackend: () => "upstash",
    mailLeadOnly: async () => (emails.push("lead only"), true),
    // As the real ones: the outcome of each email is written with the post's own writer.
    notifyOwner: async (inquiry: InquiryRow, write: Save) => {
      emails.push("owner");
      await write(["inquiries", "update", inquiry.id, { emailStatus: "SENT" }]);
    },
    sendAutoReply: async (inquiry: InquiryRow, write: Save) => {
      emails.push("visitor");
      await write(["inquiries", "update", inquiry.id, { autoReplyStatus: "SENT" }]);
    },
    after: (task: () => Promise<void>) => void pending.push(task()),
  } as unknown as SubmitInquiryDeps;
  const names = (writes: Write[]) => writes.map(([repo, method]) => `${repo}.${String(method)}`);
  return { deps, stored, queued, names, emails, buckets, databaseAsked: () => asked, settle: () => Promise.all(pending) };
}

/** One argument of a write, counted from the repository name. */
const part = (write: Write | undefined, index: number) => (write as readonly unknown[] | undefined)?.[index];
/** The lead a create write carries. */
const leadOf = (write: Write | undefined) => part(write, 2) as InquiryRow | undefined;
/** A linker as /api/chat/contact has it: one write with the post's writer. */
const link = async (inquiry: InquiryRow, save: Save) => void (await save(["chat", "linkInquiry", "session-1", inquiry.id]));
// A known IP: without one there is no duplicate check (and no per-IP limit).
process.env.TRUSTED_PROXY_HOPS = "1";
const X_IP = { "x-forwarded-for": "203.0.113.9" };

test("a chat form post becomes a lead, is handed to the linker once, and sends both emails", async () => {
  const f = fakes();
  const linked: string[] = [];
  const response = await submitInquiry(post(), { source: "chatbot", onCreated: async (inquiry) => void linked.push(inquiry.id) }, f.deps);
  await f.settle();
  assert.equal(response.status, 200);
  const lead = leadOf(f.stored[0]);
  assert.deepEqual([lead?.source, lead?.email, lead?.status], ["chatbot", "ada@example.com", "NEW"]);
  // The id and the time are made before the write, so a queued lead is the same row later.
  assert.ok(lead?.id && lead.createdAt instanceof Date);
  assert.deepEqual(linked, [lead.id]);
  assert.deepEqual(f.emails.sort(), ["owner", "visitor"]);
  assert.ok(f.buckets.includes("contact:global"));
  assert.deepEqual(f.queued, []);
});

test("a post that fails a check does not use up the limit shared by every visitor", async () => {
  for (const [request, options] of [[post({ token: "a.b" }), {}], [post({ email: "nope" }), {}], [post({ website: "http://spam" }), {}], [post(), { turnstile: false }]] as [NextRequest, FakeOptions][]) {
    const f = fakes(options);
    await submitInquiry(request, { source: "contact-form" }, f.deps);
    assert.ok(!f.buckets.includes("contact:global"));
  }
});

test("the contact form keeps its own source", async () => {
  const f = fakes();
  await submitInquiry(post(), { source: "contact-form" }, f.deps);
  assert.equal(leadOf(f.stored[0])?.source, "contact-form");
});

test("a refused post stores nothing", async (t) => {
  const cases: [string, NextRequest, FakeOptions, number][] = [
    ["another site", post({}, "https://evil.example"), {}, 403],
    ["over the limit", post(), { limited: "contact:global" }, 429],
    ["invalid fields", post({ email: "nope" }), {}, 400],
    ["bad timing token", post({ token: "a.b" }), {}, 403],
    ["Turnstile refused", post(), { turnstile: false }, 403],
    // Silent success: a bot learns nothing.
    ["honeypot filled in", post({ website: "http://spam" }), {}, 200],
    ["sent twice", post({}, undefined, X_IP), { duplicate: true }, 200],
  ];
  for (const [name, request, options, status] of cases) {
    await t.test(name, async () => {
      const f = fakes(options);
      const response = await submitInquiry(request, { source: "chatbot", onCreated: async () => assert.fail("must not link") }, f.deps);
      assert.equal(response.status, status);
      assert.deepEqual([...f.stored, ...f.queued], []);
    });
  }
});

test("spam is stored but sends no email", async () => {
  const f = fakes();
  // A throwaway address and four links score above the threshold (lib/inquiries/spam.ts).
  const spam = { email: "ada@mailinator.com", message: "Rank first: http://a.example http://b.example http://c.example http://d.example" };
  assert.equal((await submitInquiry(post(spam), { source: "chatbot" }, f.deps)).status, 200);
  await f.settle();
  assert.equal(leadOf(f.stored[0])?.status, "SPAM");
  assert.deepEqual(f.emails, []);
});

test("while the database rests the lead is held, the owner and the visitor are both emailed, and nothing is refused", async () => {
  const f = fakes({ database: "resting" });
  const response = await submitInquiry(post({}, undefined, X_IP), { source: "chatbot", onCreated: link }, f.deps);
  await f.settle();
  assert.equal(response.status, 200);
  assert.deepEqual(f.emails.sort(), ["owner", "visitor"]);
  // The database is neither read nor written. The queue is in order: the lead, its link, then what the emails record.
  assert.equal(f.databaseAsked(), 0);
  assert.deepEqual(f.stored, []);
  assert.deepEqual(f.names(f.queued), ["inquiries.create", "chat.linkInquiry", "inquiries.update", "inquiries.update"]);
  const lead = leadOf(f.queued[0]);
  assert.ok(lead?.id && lead.createdAt instanceof Date);
  assert.deepEqual(f.queued.slice(1).map((write) => part(write, write[0] === "chat" ? 3 : 2)), [lead.id, lead.id, lead.id]);
});

test("the same post twice while the database rests is held once, and both are answered alike", async () => {
  const f = fakes({ database: "resting" });
  for (let turn = 0; turn < 2; turn += 1) assert.equal((await submitInquiry(post({}, undefined, X_IP), { source: "contact-form" }, f.deps)).status, 200);
  await f.settle();
  assert.deepEqual(f.names(f.queued).filter((name) => name === "inquiries.create"), ["inquiries.create"]);
  assert.equal(f.databaseAsked(), 0);
  // Another message from the same visitor is a new lead.
  await submitInquiry(post({ message: "One more thing: when could you start?" }, undefined, X_IP), { source: "contact-form" }, f.deps);
  assert.equal(f.names(f.queued).filter((name) => name === "inquiries.create").length, 2);
});

test("a database that stops answering during the post sends the lead to the queue, with both emails", async () => {
  const f = fakes({ database: "down" });
  assert.equal((await submitInquiry(post({}, undefined, X_IP), { source: "contact-form" }, f.deps)).status, 200);
  await f.settle();
  assert.equal(f.databaseAsked(), 1);
  assert.deepEqual(f.names(f.queued), ["inquiries.create", "inquiries.update", "inquiries.update"]);
  assert.deepEqual(f.emails.sort(), ["owner", "visitor"]);
});

test("when neither the database nor the queue takes the lead, the owner gets it by email alone", async () => {
  const f = fakes({ database: "down", queue: false });
  const mailed: string[] = [];
  const deps = { ...f.deps, mailLeadOnly: async (lead: { email: string }) => (mailed.push(lead.email), true) } as unknown as SubmitInquiryDeps;
  assert.equal((await submitInquiry(post({}, undefined, X_IP), { source: "contact-form" }, deps)).status, 200);
  assert.deepEqual(mailed, ["ada@example.com"]);
  assert.deepEqual(f.emails, []);

  // The email failed too: the visitor is told, so they can write another way. Their retry is not taken for a duplicate.
  const g = fakes({ database: "down", queue: false });
  const failing = { ...g.deps, mailLeadOnly: async () => false } as unknown as SubmitInquiryDeps;
  assert.equal((await submitInquiry(post({}, undefined, X_IP), { source: "contact-form" }, failing)).status, 500);
  assert.equal((await submitInquiry(post({}, undefined, X_IP), { source: "contact-form" }, failing)).status, 500);
});

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { NextRequest } from "next/server";

import type { InquiryRow } from "@/lib/data/inquiries";
import { parseEnv } from "@/lib/env";

import type { CreateInquiryInput } from "./service";
import { submitInquiry, type SubmitInquiryDeps } from "./submit";

const SECRET = "x".repeat(40);

/** A timing token issued ten seconds ago; a new one is refused for its first three seconds. */
function agedToken(): string {
  const json = JSON.stringify({ iat: Date.now() - 10_000, nonce: "n" });
  return `${Buffer.from(json).toString("base64url")}.${createHmac("sha256", SECRET).update(json).digest("base64url")}`;
}

function post(body: Record<string, unknown> = {}, origin = "http://localhost"): NextRequest {
  return new NextRequest("http://localhost/api/chat/contact", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", origin },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", message: "I would like to hire you.", token: agedToken(), turnstileToken: "t", ...body }),
  });
}

function fakes(options: { limited?: string; turnstile?: boolean; status?: "NEW" | "SPAM"; duplicate?: boolean; resting?: boolean } = {}) {
  const created: CreateInquiryInput[] = [];
  const emails: string[] = [];
  const buckets: string[] = [];
  const pending: Promise<unknown>[] = [];
  const row = { id: "lead-1", status: options.status ?? "NEW" } as InquiryRow;
  const deps = {
    getEnv: () => parseEnv({ INTERNAL_SIGNING_SECRET: SECRET }),
    limit: async (name: string) => {
      buckets.push(name);
      return { ok: name !== options.limited, resetSeconds: 60 };
    },
    checkTurnstile: async () => (options.turnstile === false ? { ok: false, reason: "refused" } : { ok: true }),
    findRecentDuplicate: async () => (options.duplicate ? row : null),
    createInquiry: async (input: CreateInquiryInput) => {
      created.push(input);
      return row;
    },
    databaseResting: async () => options.resting ?? false,
    mailLeadOnly: async () => (emails.push("lead only"), true),
    notifyOwner: async () => void emails.push("owner"),
    sendAutoReply: async () => void emails.push("visitor"),
    after: (task: () => Promise<void>) => void pending.push(task()),
  } as unknown as SubmitInquiryDeps;
  return { deps, created, emails, buckets, settle: () => Promise.all(pending) };
}

test("a chat form post becomes a lead, is handed to the linker once, and sends both emails", async () => {
  const f = fakes();
  const linked: string[] = [];
  const response = await submitInquiry(post(), { source: "chatbot", onCreated: async (inquiry) => void linked.push(inquiry.id) }, f.deps);
  await f.settle();
  assert.equal(response.status, 200);
  assert.deepEqual(f.created.map(({ source, email }) => ({ source, email })), [{ source: "chatbot", email: "ada@example.com" }]);
  assert.deepEqual(linked, ["lead-1"]);
  assert.deepEqual(f.emails.sort(), ["owner", "visitor"]);
  assert.ok(f.buckets.includes("contact:global"));
});

test("the contact form keeps its own source", async () => {
  const f = fakes();
  await submitInquiry(post(), { source: "contact-form" }, f.deps);
  assert.equal(f.created[0]?.source, "contact-form");
});

test("a refused post stores nothing", async (t) => {
  const cases: [string, NextRequest, Parameters<typeof fakes>[0], number][] = [
    ["another site", post({}, "https://evil.example"), {}, 403],
    ["over the limit", post(), { limited: "contact:global" }, 429],
    ["invalid fields", post({ email: "nope" }), {}, 400],
    ["bad timing token", post({ token: "a.b" }), {}, 403],
    ["Turnstile refused", post(), { turnstile: false }, 403],
    // Silent success: a bot learns nothing.
    ["honeypot filled in", post({ website: "http://spam" }), {}, 200],
    ["sent twice", post(), { duplicate: true }, 200],
  ];
  for (const [name, request, options, status] of cases) {
    await t.test(name, async () => {
      const f = fakes(options);
      const response = await submitInquiry(request, { source: "chatbot", onCreated: async () => assert.fail("must not link") }, f.deps);
      assert.equal(response.status, status);
      assert.equal(f.created.length, 0);
    });
  }
});

test("spam is stored but sends no email", async () => {
  const f = fakes({ status: "SPAM" });
  assert.equal((await submitInquiry(post(), { source: "chatbot" }, f.deps)).status, 200);
  await f.settle();
  assert.equal(f.created.length, 1);
  assert.deepEqual(f.emails, []);
});

test("while the database is down, the owner gets the lead by email", async () => {
  const down = async () => { throw new Error("Your project has exceeded the compute time quota."); };
  const mailed: string[] = [];
  const f = fakes();
  const deps = { ...f.deps, findRecentDuplicate: down, mailLeadOnly: async (lead: { email: string }) => (mailed.push(lead.email), true) } as unknown as SubmitInquiryDeps;
  assert.equal((await submitInquiry(post(), { source: "contact-form" }, deps)).status, 200);
  assert.deepEqual(mailed, ["ada@example.com"]);
  // The email failed too: the visitor is told, so they can write another way.
  assert.equal((await submitInquiry(post(), { source: "contact-form" }, { ...deps, mailLeadOnly: async () => false })).status, 500);
});

test("while the database rests the message reaches the owner by email and nothing is stored", async () => {
  const f = fakes({ resting: true });
  const response = await submitInquiry(post(), { source: "contact-form" }, f.deps);
  await f.settle();
  assert.equal(response.status, 200);
  assert.deepEqual([f.created.length, f.emails], [0, ["lead only"]]);
});

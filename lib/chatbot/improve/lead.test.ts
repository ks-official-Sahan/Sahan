import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiProvider } from "@sahan-sac/ai-core/providers";

import { draftFromLead, noTrainingProviders, type LeadDraftDeps } from "./lead";

const actor = { id: "u1", email: "dev@example.com", role: "DEVELOPER" };

function world(source = "contact-form") {
  const sent: string[] = [];
  const created: Array<Record<string, unknown>> = [];
  const lead = { id: "lead1", name: "Kamal Silva", email: "kamal@acme.lk", topic: null, source, message: "Kamal here from Acme. We need a React shop with online payments." };
  const inquiries = { findById: async (id: string) => (id === "lead1" ? lead : null) };
  const tx = { inquiries, draftAnswers: { create: async (input: Record<string, unknown>) => (created.push(input), { id: "d1", ...input }) } };
  const deps = {
    repos: { inquiries, knowledge: { all: async () => [{ kind: "skill", title: "React", text: "" }, { kind: "feedback", title: "Acme", text: "Silva" }] } },
    withTx: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    audit: async () => {},
    propose: async (text: string) => (sent.push(text), { ok: true, question: "Can you build a shop?", answer: "" }),
  } as unknown as LeadDraftDeps;
  return { sent, created, deps };
}

test("the AI gets the redacted text, and the draft waits as one from this lead", async () => {
  const w = world();
  assert.deepEqual(await draftFromLead({ inquiryId: "lead1", actor }, w.deps), { ok: true });
  assert.equal(w.sent.length, 1);
  assert.doesNotMatch(w.sent[0], /kamal|silva|acme/i);
  assert.match(w.sent[0], /React shop/);
  assert.deepEqual(w.created, [{ question: "Can you build a shop?", answer: "", origin: "lead", inquiryId: "lead1", createdById: "u1" }]);
});

test("a lead from the chatbot form or a privacy request is never sent", async () => {
  for (const source of ["chatbot", "privacy-request"]) {
    const w = world(source);
    assert.deepEqual(await draftFromLead({ inquiryId: "lead1", actor }, w.deps), { ok: false, error: "not_usable" });
    assert.deepEqual([w.sent, w.created], [[], []]);
  }
});

test("only Providers whose terms say no training are kept; unknown and custom ones are not", () => {
  const providers = ["openai", "gemini", "groq", "my-custom"].map((group) => ({ name: `${group}:m`, group }) as AiProvider);
  assert.deepEqual(noTrainingProviders(providers).map(({ group }) => group), ["openai"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { Site } from "@/config/site";

import { privateTrainingErrors, trainingFacts } from "./training";

const entry = (answer: string, question = "How do I reach you?") => ({ question, answer });

test("a private detail is refused in the field that holds it", () => {
  assert.deepEqual(Object.keys(privateTrainingErrors(entry("Write to nimal@example.lk."))!), ["answer"]);
  assert.deepEqual(Object.keys(privateTrainingErrors(entry("Yes, we did.", "Did you call +94 77 123 4567?"))!), ["question"]);
  assert.match(privateTrainingErrors(entry("Use gsk_abcdefghij1234567890abcdef."))!.answer!, /secret key/);
  assert.equal(privateTrainingErrors(entry("A small site takes 2 to 3 weeks.")), null);
});

test("the site's own public contact details stay allowed, in any usual form", () => {
  for (const own of [Site.email, Site.email.toUpperCase(), Site.phone, Site.phoneDisplay, "0768701148", "076 870 1148", Site.whatsAppUrl.split("?")[0]]) {
    assert.equal(privateTrainingErrors(entry(`Reach me at ${own}.`)), null, own);
  }
});

test("another detail next to the site's own is still found", () => {
  assert.ok(privateTrainingErrors(entry(`Mail ${Site.email} or nimal@example.lk.`)));
  assert.ok(privateTrainingErrors(entry(`Call ${Site.phoneDisplay} or +94 77 123 4567.`)));
  assert.ok(privateTrainingErrors(entry(`Mail x${Site.email}.`)));
});

test("an audit row holds no text of the entry", () => {
  const row = { id: "t1", category: "FAQ", question: "Private?", answer: "Words", priority: 1, isActive: true, createdById: null, createdAt: new Date(), updatedAt: new Date() };
  assert.deepEqual(trainingFacts(row), { category: "FAQ", priority: 1, isActive: true });
});

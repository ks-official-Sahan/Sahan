import assert from "node:assert/strict";
import { test } from "node:test";

import { publicWords, redactLead, redactQuestion } from "./redact";

test("contact details, links and names given by the visitor are removed from a question", () => {
  const clean = redactQuestion("Hi, my name is nimal Perera, mail nimal@acme.lk or +94 77 123 4567, see https://acme.lk/x and acme.com. How long does a site take?")!;
  for (const gone of ["nimal", "Perera", "acme", "77", "4567"]) assert.ok(!clean.toLowerCase().includes(gone.toLowerCase()), `${gone} stayed in: ${clean}`);
  assert.match(clean, /How long does a site take\?$/);
});

test("every email and number goes, not only the first", () => {
  const clean = redactQuestion("Write to a@b.co and c@d.co, call 0771234567 or 0777654321, id 981234567V. Is that fine?")!;
  assert.doesNotMatch(clean, /@|\d{3}/);
});

test("an ordinary question is unchanged", () => {
  for (const question of ["Do you know Next.js and ASP.NET?", "Did you work with Salesforce in 2024?", "ඔබ ජංගම යෙදුම් සාදනවාද?"]) assert.equal(redactQuestion(question), question);
});

test("a name in lower case goes after a phrase that introduces it", () => {
  for (const question of [
    "i'm john perera from acme, can you fix my shop's payroll?",
    "hi i am john perera and i need help with my shop",
    "this is john from acme corp, can you help my shop?",
    "I’m john. Can you fix my shop?",
    "i work at acme, can you fix my shop?",
    "can you fix my shop? thanks, john perera",
  ]) {
    const clean = redactQuestion(question)!;
    assert.doesNotMatch(clean, /john|perera|acme|corp/i, clean);
    assert.match(clean, /my shop/);
  }
});

test("ordinary words after the same phrases stay", () => {
  for (const question of [
    "i'm looking at your site, can you build one like it?",
    "i'm interested, how do we start?",
    "i'm not sure, do you use react?",
    "i am a student from colombo, do you teach?",
    "this is great, how did you build it?",
    "how do i start? thanks in advance",
    "we are looking for a developer",
    "do i work with you directly?",
  ]) assert.equal(redactQuestion(question), question);
});

test("with the public words, other capitalised words go from a question and those stay", () => {
  const known = publicWords([{ kind: "skill", title: "Next.js", text: "ASP.NET" }, { kind: "work", title: "Globex portal", text: "" }]);
  assert.equal(redactQuestion("Is Kamal Silva's site delayed?", known), "Is [removed] site delayed?");
  assert.equal(redactQuestion("Did you build the Globex site?", known), "Did you build the [removed] site?");
  for (const question of ["Do you know Next.js and ASP.NET?", "What is Sahan's experience?", "Who is Sahan Sachintha?", "Can I see your CV?"]) assert.equal(redactQuestion(question, known), question);
});

test("a question with a secret is dropped", () => {
  assert.equal(redactQuestion(`Is this key right: sk-${"a1B2".repeat(12)}?`), null);
});

const lead = {
  name: "Kamal Silva",
  email: "kamal@acmestudio.lk",
  topic: "Website for Acme Studio",
  message: "Hello, I am Kamal from acme studio. Globex and Jane Doe told me about you. We need a React shop with payments. Call 0771234567.",
};

test("a lead loses names, contact and company details, and keeps public technology names", () => {
  const clean = redactLead(lead, new Set(["react"]))!;
  assert.doesNotMatch(clean, /kamal|silva|acme|studio|globex|jane|doe|\d{3}/i);
  assert.match(clean, /We need a React shop with payments/);
});

test("an unknown capitalised word goes, also at the start of a sentence", () => {
  const clean = redactLead({ ...lead, topic: null, message: "Initech wants a booking page for guests. Can you build that?" }, new Set())!;
  assert.doesNotMatch(clean, /initech/i);
  assert.match(clean, /wants a booking page for guests\. Can you build that\?/);
});

test("a lead with nothing left cannot be used", () => {
  assert.equal(redactLead({ ...lead, topic: null, message: "Kamal Silva, kamal@acmestudio.lk" }, new Set()), null);
});

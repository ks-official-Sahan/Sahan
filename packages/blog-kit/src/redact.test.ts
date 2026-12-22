import assert from "node:assert/strict";
import { test } from "node:test";

import { leadText, mentionIn, privateRepositoryText, redactPrivate, unpublishedWorkText } from "./redact";

const gone = (text: string, planted: string, options?: Parameters<typeof redactPrivate>[1]) =>
  assert.equal(redactPrivate(text, options).toLowerCase().includes(planted.toLowerCase()), false, `${planted} came out of: ${redactPrivate(text, options)}`);

test("links, emails, phone numbers, addresses, file names and commit ids are removed", () => {
  for (const planted of [
    "https://github.com/sahan/secret-repo",
    "git@github.com:sahan/secret-repo.git",
    "www.acme.com",
    "acme.com/portal",
    "acme-portal.lk",
    "localhost:3000/admin",
    "192.168.1.20",
    "jo.perera@acme.com",
    "jo (at) acme (dot) com",
    "+94 77 123 4567",
    "(011) 234-5678",
    "42 Galle Road",
    "lib/auth/session.ts",
    "/etc/passwd",
    "session.ts",
    ".env.local",
    "0d510a8f",
  ]) {
    gone(`Please see ${planted} for this.`, planted);
  }
});

test("a secret is removed, also when it is split by an invisible character", () => {
  const secret = `ghp_${"a1B2".repeat(9)}`;
  gone(`The token is ${secret} now.`, secret);
  gone(`The token is ${secret.slice(0, 8)}\u200b${secret.slice(8)} now.`, secret);
});

test("source code is removed", () => {
  gone("We do this:\n```ts\nconst plantedCode = 1\n```\nDone.", "plantedCode");
  gone("We do this:\n```\nplantedCode without an end", "plantedCode");
  gone("import { plantedCode } from 'x';", "plantedCode");
  gone("  return plantedCode();", "plantedCode");
});

test("ordinary writing is kept", () => {
  const text = "Languages: TypeScript, C#\nBuilt with Next.js and Node.js in 2019-2024. It cut the wait by 40% on 2024-12-05.";
  assert.equal(redactPrivate(text), text);
});

test("a person's own details are removed wherever they appear", () => {
  const person = { name: "Jo Perera", email: "jperera@acme-studio.com", phone: "0771234567" };
  const text = "PERERA here, for Acme Studio. Call 0771234567, ask for jo or jperera.";
  for (const planted of ["perera", "acme", "0771234567", " jo "]) gone(text, planted, { person, people: true });
});

test("names and companies beside common words are removed from a lead", () => {
  gone("Hi I am Kamal Silva and I need a site.", "Kamal", { people: true });
  gone("I need a site.\n\nBest regards,\nKamal Silva", "Silva", { people: true });
  gone("Speak to Mr. Fernando first.", "Fernando", { people: true });
  gone("We are Blue Ocean (Pvt) Ltd and need a site.", "Ocean", { people: true });
});

test("a person whose name is part of a replacement does not break it", () => {
  assert.equal(redactPrivate("See https://a.com now", { person: { name: "Link" } }), "See [link removed] now");
});

test("text cut at the limit does not leave half an address", () => {
  const text = `${"word ".repeat(2399)}jo@plantedcompany.com`;
  gone(text, "jo@pl");
});

test("a field that is not approved never comes out", () => {
  const repo = { name: "api", description: "Billing", languages: ["Go"], topics: ["billing"], url: "https://PLANTED", readme: "PLANTED" };
  assert.equal(privateRepositoryText(repo).includes("PLANTED"), false);
  assert.match(privateRepositoryText(repo), /Billing[\s\S]*Go[\s\S]*billing/);

  const work = { title: "Till", links: [{ url: "https://PLANTED" }], path: "/works/PLANTED", organizationUrl: "https://PLANTED" };
  assert.equal(unpublishedWorkText(work as unknown as Parameters<typeof unpublishedWorkText>[0]).includes("PLANTED"), false);

  const lead = { topic: "Web", message: "Hello", name: "PLANTED", email: "PLANTED", phone: "PLANTED", notes: "PLANTED" };
  assert.equal(leadText(lead).includes("PLANTED"), false);
});

test("the output check finds a name however it is written, and any link", () => {
  const watch = { names: ["secret-rocket"], links: ["https://github.com/sahan/secret-rocket", "/updates/hidden-post"] };
  for (const text of ["Meet Secret Rocket.", "<p>secret<em>_rocket</em></p>", "the secretRocket tool", "<b>Secret</b> <i>Rocket</i>", "Secret%20Rocket at 100%"]) {
    assert.equal(mentionIn(text, watch), "name", text);
  }
  for (const text of ['<a href="https://github.com/sahan/secret-rocket">x</a>', '<a href="https://sahan.com/updates/hidden-post?a=1">x</a>', '<a href="/updates/hidden%2Dpost">x</a>']) {
    assert.equal(mentionIn(text, watch), "link", text);
  }
  assert.equal(mentionIn("A rocket with no secret.", watch), null);
  assert.equal(mentionIn("A rapid start.", { names: ["api"], links: [] }), null);
});

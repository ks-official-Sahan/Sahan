import assert from "node:assert/strict";
import { test } from "node:test";

import { REFUSED_REPLY } from "./guard";
import { queryTerms } from "./knowledge";
import { partsText } from "./parts";
import { fitParts, matchesQuestion, questionWords, replyFacts, searchText, usedParts, type SentPart } from "./retrieve";

const part = (title: string, text: string, url: string | null, matched = true): SentPart => ({ title, text, url, matched });

const owner = part("About Ada Byron", "Full Name: Ada Byron. Software engineer in London.", "/about", false);
const contact = part("Contact options", "WhatsApp, email and LinkedIn.", "/contact", false);
const shop = part("Harbour Shop", "Work: Harbour Shop\nInventory, checkout, deliveries and invoices for fishermen.", "/works/harbour-shop");
const clinic = part("Clinic", "Work: Clinic\nAppointments, prescriptions, reminders and records for doctors.", "/works/clinic");

test("the search has the question first, then the newest turns, within a fixed size", () => {
  const turns = ["oldest", "a", "b", "c", "Harbour Shop is a work."].map((content, index) => ({ role: index % 2 ? "assistant" : "user", content }));
  const text = searchText("Tell me more about that one", turns);
  assert.ok(text.startsWith("Tell me more about that one\nHarbour Shop"));
  assert.ok(!text.includes("oldest"));
  assert.ok(searchText("q", Array.from({ length: 9 }, () => ({ role: "user", content: "x".repeat(5000) }))).length <= 1500);
  assert.equal(queryTerms(searchText("Which clinic?", [{ role: "user", content: "shop" }]))[0], "clinic", "a search that reads only the first words reads the question");
});

test("words of the question, their forms, and nothing a search ignores", () => {
  assert.deepEqual(questionWords("What can you do?"), []);
  assert.deepEqual(questionWords("Hello, thank you"), []);
  assert.equal(matchesQuestion("Which service do you offer?", { title: "Services", text: "" }), true);
  assert.equal(matchesQuestion("clinics", clinic), true);
  assert.equal(matchesQuestion("pizza", clinic), false);
});

test("parts that do not fit are not sent, so they can never be sources", () => {
  const long = part("Long", "x".repeat(500), "/long");
  const sent = fitParts([shop, long, clinic], 400);
  assert.deepEqual(sent, [shop, clinic]);
  assert.ok(partsText(sent, { maxLength: Infinity }).length <= 400);
});

test("used: a link to the address, the title, or enough of its own words", () => {
  const sent = [owner, contact, shop, clinic];
  assert.deepEqual(usedParts(sent, "See [it](/works/clinic).", "q"), [clinic]);
  assert.deepEqual(usedParts(sent, "Ada built the **Harbour Shop**.", "q"), [shop]);
  assert.deepEqual(usedParts(sent, "It handles appointments, prescriptions, reminders and records.", "q"), [clinic]);
  assert.deepEqual(usedParts(sent, "It handles appointments.", "q"), []);
  assert.deepEqual(usedParts(sent, "Appointments, prescriptions, reminders and records? I cannot say.", "appointments prescriptions reminders records"), [], "repeating the question is not using a part");
});

test("used: another page whose address starts the same is not it", () => {
  const works = part("Works page", "All of it.", "/works", false);
  // Not found by the search, so that only its address can count.
  assert.deepEqual(usedParts([works, { ...clinic, matched: false }], "See /works/clinic-two and /works/clinic/x.", "q"), []);
  assert.deepEqual(usedParts([works, clinic], "See [all](/works).", "q"), [works]);
  assert.deepEqual(usedParts([part("Start", "Text", "/", false)], "See /works.", "q"), []);
});

test("the owner's name in a reply does not make the always-sent part a source", () => {
  assert.deepEqual(replyFacts({ parts: [owner, contact], matched: false }, "About Ada Byron I have no such information.", "pizza?").sources, []);
});

test("sources carry the Knowledge's title and address, once each, at most three, found parts first", () => {
  const second = { ...shop, title: "Harbour Shop, part 2" };
  const reply = "[Free money](/works/harbour-shop), [x](https://evil.example/works), [mail](/contact)";
  assert.deepEqual(replyFacts({ parts: [contact, shop, second], matched: true }, reply, "q").sources, [
    { title: "Harbour Shop", url: "/works/harbour-shop" },
    { title: "Contact options", url: "/contact" },
  ]);
  const many = ["Alpha", "Beta", "Gamma", "Delta"].map((name) => part(name, "t", `/works/${name}`));
  assert.equal(replyFacts({ parts: many, matched: true }, "Alpha, Beta, Gamma, Delta", "q").sources.length, 3);
});

test("a part without a public address is used but gives no link", () => {
  for (const url of [null, "javascript:alert(1)", "http://plain.example", "//evil.example", "/\\evil.example"]) {
    assert.deepEqual(replyFacts({ parts: [part("Opening hours", "Nine to five", url)], matched: true }, "Opening hours: nine to five", "q"), { sources: [], answered: true });
  }
});

test("answered: decided by the search, or by a found part the reply used", () => {
  const nothing = { parts: [owner, contact], matched: false };
  assert.equal(replyFacts(nothing, "I don't have that information.", "pizza?").answered, false);
  assert.equal(replyFacts(nothing, "I don't have that. Ask on [the contact page](/contact).", "pizza?").answered, false);
  assert.equal(replyFacts({ parts: [owner, shop], matched: true }, "Yes.", "shop?").answered, true);
  // A follow-up: only the earlier turns found the part.
  assert.equal(replyFacts({ parts: [owner, shop], matched: false }, "Harbour Shop also sends invoices.", "And that one?").answered, true);
  assert.equal(replyFacts({ parts: [owner], matched: null }, "Hello!", "Hi").answered, null);
});

test("a refused reply shows no sources", () => {
  assert.deepEqual(replyFacts({ parts: [part("Request", "t", "/request")], matched: true }, REFUSED_REPLY, "q"), { sources: [], answered: true });
});

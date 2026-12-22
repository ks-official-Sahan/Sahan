import assert from "node:assert/strict";
import { test } from "node:test";

import { asksForContact } from "./contact-intent";

test("messages that ask to hire or contact show the form", () => {
  for (const message of ["Can I hire you?", "How do I contact Sahan?", "I'd like to get in touch", "can I get a quote", "I want to work with you"]) {
    assert.equal(asksForContact(message), true, message);
  }
});

test("other questions, and contact details alone, do not", () => {
  for (const message of ["What stack does he use?", "Tell me about the work on this site", "me@example.com", "+971 50 888 9477"]) {
    assert.equal(asksForContact(message), false, message);
  }
});

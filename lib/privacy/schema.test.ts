import assert from "node:assert/strict";
import { test } from "node:test";

import { privacyMessage, privacyRequestSchema, privacyTopic } from "./schema";

const base = { name: "Ana", email: "Ana@Example.com ", kind: "delete", token: "t" };

test("accepts a minimal request and normalises the email", () => {
  const parsed = privacyRequestSchema.parse(base);
  assert.equal(parsed.email, "ana@example.com");
  assert.equal(parsed.details, "");
});

test("rejects an unknown kind and header injection in the name", () => {
  assert.equal(privacyRequestSchema.safeParse({ ...base, kind: "sell" }).success, false);
  assert.equal(privacyRequestSchema.safeParse({ ...base, name: "Ana\nBcc: x" }).success, false);
});

test("topic marks the lead; message is never empty", () => {
  assert.equal(privacyTopic("delete"), "Privacy request: Delete my data");
  assert.equal(privacyMessage({ kind: "access", details: "" }), "See my data. No details given.");
  assert.equal(privacyMessage({ kind: "access", details: "Order 12" }), "Order 12");
});

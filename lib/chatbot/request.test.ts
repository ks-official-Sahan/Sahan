import assert from "node:assert/strict";
import { test } from "node:test";

import { chatRequestSchema } from "./request";

const parse = (message: unknown) => chatRequestSchema.safeParse({ sessionId: "11111111-2222-4333-8444-555555555555", message });

test("control characters leave a message; line breaks and tabs stay", () => {
  assert.equal(parse("a\u0000b\u001b[1m\r\nc\td\u0085").data?.message, "ab[1m\nc\td");
  assert.equal(parse("ඔබ සාදනවාද? 👩‍💻").data?.message, "ඔබ සාදනවාද? 👩‍💻");
});

test("a message with nothing left, or too long, is refused", () => {
  for (const message of ["", " \u0000 ", "\u0000\u0001", "x".repeat(1001), 5]) assert.equal(parse(message).success, false);
});

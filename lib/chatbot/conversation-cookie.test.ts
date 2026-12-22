import assert from "node:assert/strict";
import { test } from "node:test";

import { signChatVisitorId } from "@sahan-sac/chat-kit/visitor-cookie";

import { signConversationCookie, verifyConversationCookie } from "./conversation-cookie";

const SECRET = "test-secret";
const SESSION = "1766480000000-abc1234";

test("a signed conversation cookie gives its session id back", () => {
  assert.equal(verifyConversationCookie(signConversationCookie(SESSION, SECRET), SECRET), SESSION);
  const longest = "a".repeat(128);
  assert.equal(verifyConversationCookie(signConversationCookie(longest, SECRET), SECRET), longest);
});

test("a missing, changed or unsigned cookie names no conversation", () => {
  const [, signature] = signConversationCookie(SESSION, SECRET).split(".");
  for (const value of [undefined, "", SESSION, `${SESSION}.`, `another-session.${signature}`, signConversationCookie(SESSION, "other-secret")]) {
    assert.equal(verifyConversationCookie(value, SECRET), null);
  }
});

test("a visitor cookie does not pass as a conversation cookie", () => {
  assert.equal(verifyConversationCookie(signChatVisitorId(SESSION, SECRET), SECRET), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { finishedUntil } from "./sentences";

/** Feeds `text` one character at a time and lists what is released, the unreleased rest last. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 1; i <= text.length; i++) {
    const end = finishedUntil(text.slice(0, i), from);
    if (end > from) out.push(text.slice(from, end));
    from = end;
  }
  return [...out, text.slice(from)];
}

test("one piece per sentence, line and paragraph", () => {
  assert.deepEqual(pieces("Hi there. How are you? Good"), ["Hi there. ", "How are you? ", "Good"]);
  assert.deepEqual(pieces("- one\n- two\nEnd"), ["- one\n", "- two\n", "End"]);
});

test("a full stop inside a name, number, version or address does not end a sentence", () => {
  assert.deepEqual(pieces("Ask Dr. Perera about it. Next"), ["Ask Dr. Perera about it. ", "Next"]);
  assert.deepEqual(pieces("Use tools, e.g. React 19.2 or so. Next"), ["Use tools, e.g. React 19.2 or so. ", "Next"]);
  assert.deepEqual(pieces("See https://ada.example/a?q=1!x now. Next"), ["See https://ada.example/a?q=1!x now. ", "Next"]);
  assert.deepEqual(pieces("1. First step. Next"), ["1. First step. ", "Next"]);
});

test("code, bold text, a link's label and a tag are never cut open", () => {
  assert.deepEqual(pieces("Run:\n```\na. b. c\nd\n```\nDone. Next"), ["Run:\n", "```\na. b. c\nd\n```\n", "Done. ", "Next"]);
  assert.deepEqual(pieces("**Yes. Really.** It is. Next"), ["**Yes. Really.** It is. ", "Next"]);
  assert.deepEqual(pieces("See [the docs. Part two](https://a.example/x) now. Next"), ["See [the docs. Part two](https://a.example/x) now. ", "Next"]);
  assert.deepEqual(pieces("If one < two. And three > four. Next"), ["If one < two. And three > four. ", "Next"]);
});

test("Chinese and Japanese need no space after the full stop; an address there is not cut", () => {
  assert.deepEqual(pieces("你好。我是助手。请"), ["你好。", "我是助手。", "请"]);
  assert.deepEqual(pieces("见 https://a.example/x。好 的。请"), ["见 https://a.example/x。好 的。", "请"]);
});

test("Hindi ends on a danda; Thai, with no full stop, is cut at a space once enough waits", () => {
  assert.deepEqual(pieces("नमस्ते। मैं ठीक हूँ। और"), ["नमस्ते। ", "मैं ठीक हूँ। ", "और"]);
  const thai = "สวัสดีครับ ผมช่วยได้ ".repeat(20);
  const cut = pieces(thai);
  assert.ok(cut.length > 1);
  assert.equal(cut.join(""), thai);
});

test("a private key waits for its end", () => {
  const key = "-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----\n";
  assert.deepEqual(pieces(`${key}Next`), [key, "Next"]);
});

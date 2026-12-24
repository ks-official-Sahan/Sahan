import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiLogger } from "@sahan-sac/ai-core/log";
import type { AiOutcome, AiProvider, AiRunReport } from "@sahan-sac/ai-core/providers";

import { REFUSED_REPLY } from "./guard";
import { runChat, type RunChatInput } from "./handler";
import { streamChat } from "./stream";
import type { ChatSite } from "./types";

const site: ChatSite = {
  author: "Ada",
  authorFullName: "Ada Example",
  role: "Engineer",
  company: "Engineer at Example Ltd",
  location: "Remote",
  tagline: "Ship it",
  email: "ada@example.com",
  phoneDisplay: "+1 555 0100",
  gitHubUrl: "https://github.com/ada",
  siteUrl: "https://ada.example",
  description: "Builds things.",
};
const input: RunChatInput = { message: "Hi", config: { tone: "professional" }, site, siteHostname: "ada.example" };
const silent: AiLogger = { warn() {} };
const BROKEN: AiOutcome = { ok: false, errorClass: "transport", retryable: true };
// Built at run time so no secret scanner takes this file for a leak.
const KEY = ["sk", "-", "a1B2c3D4e5F6g7H8i9J0".repeat(2)].join("");

function streaming(name: string, pieces: string[], end?: AiOutcome): AiProvider {
  return {
    name,
    generate: async () => end ?? { ok: true, text: pieces.join("") },
    stream: async (_prompt, { onText }) => {
      for (const piece of pieces) onText(piece);
      return end ?? { ok: true, text: pieces.join("") };
    },
  };
}

async function run(...providers: AiProvider[]) {
  const sent: string[] = [];
  const reports: AiRunReport[] = [];
  const result = await streamChat(input, { providers, logger: silent, record: (report) => void reports.push(report), onSentence: (text) => sent.push(text) });
  return { sent, result, reports };
}

test("each sentence is sent once it is complete, whatever the pieces are", async () => {
  const { sent, result, reports } = await run(streaming("a", ["Hel", "lo there. I a", "m Ada's assis", "tant."]));
  assert.deepEqual(sent, ["Hello there.", " I am Ada's assistant."]);
  assert.ok(result.ok);
  assert.equal(result.ending, "complete");
  assert.equal(result.text, sent.join(""));
  assert.equal(reports.length, 1);
});

test("the streamed reply is the one runChat gives", async () => {
  for (const text of [
    "Plain. Two sentences.",
    "See https://evil.example/x and https://ada.example/works. Then /admin/users today.",
    "Use <b>bold</b> text. Is 1 < 2? Yes.",
    "- one\n- two\n\n```\na. b.\n```\nDone.",
    "<br>",
  ]) {
    const whole = await runChat(input, { providers: [streaming("a", [text])], logger: silent });
    const { sent, result } = await run(streaming("a", [...text]));
    assert.ok(whole.ok && result.ok);
    assert.equal(result.text, whole.text);
    assert.equal(sent.join(""), whole.text);
  }
});

test("a key split between two pieces never leaves, and what was shown becomes the refusal", async () => {
  const { sent, result } = await run(streaming("a", ["Sure. The key is ", KEY.slice(0, 9), KEY.slice(9), " as asked. Bye. ", "More."]));
  assert.deepEqual(sent, ["Sure."]);
  assert.ok(result.ok);
  assert.equal(result.ending, "refused");
  assert.equal(result.text, REFUSED_REPLY);
});

test("a private key spread over lines never leaves", async () => {
  const pem = ["-----BEGIN PRIVATE", " KEY-----\n", "a1B2c3D4e5F6g7H8".repeat(4), "\n", "a1B2c3D4e5F6g7H8".repeat(4), "\n-----END PRIVATE KEY-----\n", "Bye."];
  const { sent, result } = await run(streaming("a", ["Sure. ", ...pem]));
  assert.ok(result.ok);
  assert.equal(result.ending, "refused");
  assert.ok(!sent.join("").includes("BEGIN"));
});

test("a refusal does not go to another model", async () => {
  const { result } = await run(streaming("a", [`${KEY} is it. `, "More."]), streaming("b", ["Hello."]));
  assert.ok(result.ok);
  assert.equal(result.ending, "refused");
  assert.equal(result.provider, "a");
});

test("before the first sentence the next model takes over, and nothing of the first is sent", async () => {
  const { sent, result } = await run(streaming("a", ["Half a sen"], BROKEN), streaming("b", ["Full."]));
  assert.deepEqual(sent, ["Full."]);
  assert.ok(result.ok);
  assert.equal(result.provider, "b");
});

test("a later break keeps the finished sentences only", async () => {
  const { sent, result } = await run({ ...streaming("a", ["One. ", "Two. ", "Thr"], BROKEN), model: "model-a" }, streaming("b", ["No."]));
  assert.deepEqual(sent, ["One.", " Two."]);
  assert.ok(result.ok);
  assert.equal(result.ending, "cut-short");
  assert.equal(result.text, "One. Two.");
  assert.equal(result.model, "model-a");
});

test("every model failing before a sentence is a failure", async () => {
  const { sent, result } = await run(streaming("a", [], BROKEN));
  assert.deepEqual(sent, []);
  assert.equal(result.ok, false);
});

test("a visitor who leaves cancels the request and keeps what was sent", async () => {
  const visitor = new AbortController();
  let aborted = false;
  const provider: AiProvider = {
    name: "a",
    generate: async () => BROKEN,
    stream: (_prompt, { onText, signal }) =>
      new Promise((resolve) => {
        signal!.addEventListener("abort", () => {
          aborted = true;
          resolve(BROKEN);
        });
        onText("One. Two");
      }),
  };
  const result = await streamChat(input, { providers: [provider], logger: silent, signal: visitor.signal, onSentence: () => visitor.abort() });
  assert.equal(aborted, true);
  assert.ok(result.ok);
  assert.equal(result.text, "One.");
});

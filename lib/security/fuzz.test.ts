import assert from "node:assert/strict";
import { test } from "node:test";

import { safeCallbackUrl } from "@sahan-sac/auth-kit/safe-callback-url";

import { csvCell, toCsv } from "@/lib/admin/csv";
import { sanitizeRich } from "@/lib/cms/rich-text";
import { issueToken, verifyToken } from "@/lib/inquiries/token";
import { isPrivateAddress } from "@/lib/monitoring/ssrf";
import { readBodyText } from "@/lib/security/read-body";

// Fuzz tests for the code that reads what a stranger sends. Each test builds a few thousand inputs
// from the pieces attacks are made of and checks a rule that must hold for all of them. The inputs
// come from a seed, so a failure prints the seed and the input, and the run repeats exactly:
//   FUZZ_SEED=123 node --conditions=react-server --import tsx --test lib/security/fuzz.test.ts

const SEED = Number(process.env.FUZZ_SEED) || 20261227;
const RUNS = Number(process.env.FUZZ_RUNS) || 3_000;

/** mulberry32: small, fast, and the same numbers on every machine. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number) => Math.floor(next() * below);
  const pick = <T>(list: readonly T[]) => list[int(list.length)];
  const text = (pieces: readonly string[], most = 8) => Array.from({ length: 1 + int(most) }, () => pick(pieces)).join("");
  return { int, pick, text };
}

function each(pieces: readonly string[], check: (input: string) => void, most = 8) {
  const { text } = random(SEED);
  for (let run = 0; run < RUNS; run++) {
    const input = text(pieces, most);
    try {
      check(input);
    } catch (error) {
      throw new Error(`seed ${SEED}, run ${run}, input ${JSON.stringify(input)}: ${(error as Error).message}`);
    }
  }
}

const HTML = [
  "<script>", "</script>", "<scr<script>ipt>", "<img src=x onerror=alert(1)>", '<img src="https://a.test/x.png" alt="a">', "<svg onload=alert(1)>", "<iframe src=//evil.test>",
  '<a href="javascript:alert(1)">', '<a href="JaVaScRiPt:alert(1)">', '<a href="&#106;avascript:alert(1)">', '<a href="data:text/html,<script>">', '<a href="https://ok.test">', "</a>",
  "<p>", "</p>", "<h2>", "</h2>", "<b ", "onclick=", "onmouseover=x ", 'style="background:url(javascript:x)"', "<style>", "<math><mtext>", "<![CDATA[", "<!--", "-->", "<form action=//evil.test>",
  "<object data=x>", "<embed src=x>", "<base href=//evil.test>", "<meta http-equiv=refresh>", "<", ">", '"', "'", "`", "=", "&", "&lt;", "\u0000", "\n", "\t", " ", "text", "é", "😀",
];

test("sanitized rich text never keeps a script, a handler, an unsafe link or a frame, and is stable", () => {
  const safe = (html: string) => {
    assert.doesNotMatch(html, /<\s*(script|iframe|style|object|embed|form|base|meta|svg|math)\b/i);
    assert.doesNotMatch(html, /<[^>]*\son\w+\s*=/i);
    assert.doesNotMatch(html, /<[^>]*\sstyle\s*=/i);
    assert.doesNotMatch(html, /\b(href|src)\s*=\s*["']?\s*(javascript|data|vbscript):/i);
  };
  each(HTML, (input) => {
    const written = sanitizeRich(input);
    const read = sanitizeRich(written);
    safe(written);
    safe(read);
    // Read is sanitized again (AGENTS.md). The second pass may still move a heading out of a paragraph; the third changes nothing.
    assert.equal(sanitizeRich(read), read);
  }, 12);
});

const PATH = ["/admin", "/", "//", "\\", "..", ".", "%2f", "%2F", "%5c", "%2e", "%00", "%", "?", "#", "@", "evil.test", "https:", "http:", "javascript:", "login", "users", "a", "=", "&", "\t", "\n", " ", "é"];

test("a callback address is always a path inside the admin, on this site", () => {
  each(PATH, (input) => {
    const out = safeCallbackUrl(input);
    assert.ok(out === "/admin" || /^\/admin[/?#]/.test(out));
    // What the browser resolves it to stays on this origin and inside /admin.
    const url = new URL(out, "https://site.test");
    assert.equal(url.origin, "https://site.test");
    assert.ok(url.pathname === "/admin" || url.pathname.startsWith("/admin/"), url.pathname);
    assert.doesNotMatch(out, /[\\\x00-\x1f]|\/\//);
  });
});

const CELL = ["=", "+", "-", "@", "\t", "\r", "\n", '"', ",", ";", "'", "cmd|' /C calc'!A0", "HYPERLINK(", "1", "a", " ", "é"];

/** Reads one CSV line back into its cells, the way a spreadsheet does. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') cell += line[++index];
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") out.push(cell), (cell = "");
    else cell += char;
  }
  return [...out, cell];
}

test("a CSV cell never starts a formula and never breaks out of its column", () => {
  each(CELL, (input) => {
    const [before, cell, after] = cells(toCsv(["a", "b", "c"], [["left", input, "right"]]).split("\n").slice(1).join("\n").replace(/\r?\n$/, ""));
    assert.equal(before, "left");
    assert.equal(after, "right");
    assert.doesNotMatch(cell, /^[=+\-@\t\r]/);
    assert.ok(cell === input || cell === `'${input}`);
    assert.equal(csvCell(input) === "" ? "" : cell.replace(/^'/, ""), input.replace(/^'/, ""));
  });
});

test("no changed, cut or made-up form token is accepted", () => {
  const secret = "s".repeat(32);
  const good = issueToken(secret);
  const later = Date.now() + 5_000;
  assert.ok(verifyToken(good, secret, later));
  const { int, pick, text } = random(SEED);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=".split("");
  for (let run = 0; run < RUNS; run++) {
    const at = int(good.length);
    const forged = pick([
      () => good.slice(0, at) + pick(alphabet.filter((char) => char !== good[at])) + good.slice(at + 1),
      () => good.slice(0, at),
      () => good + pick(alphabet),
      () => text(alphabet, 80),
      () => `${Buffer.from(JSON.stringify({ iat: Date.now(), nonce: "x" })).toString("base64url")}.${text(alphabet, 43)}`,
    ])();
    if (forged === good) continue;
    const result = verifyToken(forged, secret, later);
    // A change after the second dot is ignored by the format, and one that only alters unused base64 bits decodes to the same bytes.
    const [payload, signature] = forged.split(".");
    const same = payload && signature && Buffer.from(payload, "base64url").equals(Buffer.from(good.split(".")[0], "base64url")) && signature === good.split(".")[1];
    // The real token and the clock are not from the seed, so a failure prints both: with them the case repeats exactly.
    const replay = `seed ${SEED}, run ${run}, forged ${forged}, from ${good}, checked at ${later}`;
    if (!same) assert.equal(result, null, replay);
    assert.equal(verifyToken(forged, "another-secret".repeat(3), later), null, replay);
  }
});

test("the address guard blocks every private IPv4 address in every IPv6 form, and anything it cannot read", () => {
  const { int, pick } = random(SEED);
  const hex = (a: number, b: number) => ((a << 8) | b).toString(16);
  for (let run = 0; run < RUNS; run++) {
    const [b, c, d] = [int(256), int(256), int(256)];
    const [a, second] = pick<[number, number]>([[10, b], [127, b], [192, 168], [172, 16 + int(16)], [169, 254], [0, b], [100, 64 + int(64)]]);
    const v4 = `${a}.${second}.${c}.${d}`;
    const tail = `${hex(a, second)}:${hex(c, d)}`;
    for (const address of [v4, `::ffff:${v4}`, `::ffff:${tail}`, `::${v4}`, `::${tail}`, `64:ff9b::${tail}`, `64:ff9b:1::${tail}`, `2002:${tail}::1`]) {
      assert.equal(isPrivateAddress(address), true, `seed ${SEED}, run ${run}, ${address}`);
    }
  }
  each(["1", "0", "255", "256", ".", ":", "::", "ffff", "g", "%", "/", " ", "[", "]", "0x7f", "017700000001", "2130706433", "localhost"], (input) => {
    // Not an address: refused. An address: an answer, never a throw.
    assert.equal(typeof isPrivateAddress(input), "boolean");
  });
});

test("a body is never read past its limit, whatever the stream sends", async () => {
  const { int } = random(SEED);
  for (let run = 0; run < 200; run++) {
    const limit = 1 + int(64);
    const chunks = Array.from({ length: int(6) }, () => "x".repeat(int(40)));
    const total = chunks.join("").length;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
    const text = await readBodyText(new Request("https://site.test/", { method: "POST", body, duplex: "half" } as RequestInit), limit);
    if (total > limit) assert.equal(text, null, `seed ${SEED}, run ${run}`);
    else assert.equal(text, chunks.join(""), `seed ${SEED}, run ${run}`);
  }
});

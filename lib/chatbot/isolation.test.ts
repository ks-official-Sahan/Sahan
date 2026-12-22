import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";

// The chatbot's main protection: a chat request can reach the Knowledge, its
// settings and its own conversations, and no other content. The test follows the
// imports from the chat route through lib/chatbot and checks each file against a
// list of what it may import. Add to the list only what holds no site content.

const ROOT = join(import.meta.dirname, "../..");
const ROUTE = "app/api/chat/route.ts";

const ALLOWED = [
  /^node:crypto$/,
  /^server-only$/,
  /^next\/(headers|server)$/,
  /^react$/,
  /^zod$/,
  /^@sahan-sac\/(ai-core|chat-kit)\//,
  /^@\/config\/site$/,
  /^@\/lib\/ai\//,
  /^@\/lib\/cache\/(fallback|ratelimit)$/,
  /^@\/lib\/(env|log|site-url)$/,
  /^@\/lib\/security\//,
  /^@\/lib\/settings\/(schema|service)$/,
  /^@\/lib\/data\/knowledge-reader$/,
];

const importsOf = (source: string) =>
  [...source.matchAll(/(?:^|[\s;])(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|\b(?:import|require)\(\s*["']([^"']+)["']/g)].map((match) => match[1] ?? match[2]);

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

/** The file of an import inside lib/chatbot, or null for anything else. */
function chatbotFile(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? relative(ROOT, join(ROOT, dirname(from), specifier)) : null;
  if (!base?.startsWith("lib/chatbot/")) return null;
  const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((file) => existsSync(join(ROOT, file)));
  assert.ok(found, `${from} imports ${specifier}, which was not found`);
  return found;
}

function chatRequestFiles(): Map<string, string[]> {
  const files = new Map<string, string[]>();
  const queue = [ROUTE];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (files.has(file)) continue;
    const outside: string[] = [];
    for (const specifier of importsOf(read(file))) {
      const next = chatbotFile(file, specifier);
      if (next) queue.push(next);
      else outside.push(specifier);
    }
    files.set(file, outside);
  }
  return files;
}

test("the import reader sees every form of import, and skips types", () => {
  const source = `import "a";\nimport b from "b";\nimport {\n  c,\n} from "c";\nexport { d } from "d";\nconst e = await import("e");\nimport type { F } from "f";`;
  assert.deepEqual(importsOf(source), ["a", "b", "c", "d", "e"]);
});

test("a chat request cannot import the database client, admin code or repositories beyond the Knowledge reader", () => {
  const files = chatRequestFiles();
  assert.ok(files.has("lib/chatbot/knowledge.ts"), "the walk must reach the Knowledge");
  for (const [file, specifiers] of files) {
    for (const specifier of specifiers) {
      // The conversations of the chatbot itself; the next test holds this file to them.
      if (file === "lib/chatbot/session.ts" && specifier === "@/lib/data") continue;
      assert.ok(ALLOWED.some((rule) => rule.test(specifier)), `${file} must not import ${specifier}`);
    }
  }
});

test("a chat request never reaches the code that fills the Knowledge", () => {
  assert.deepEqual([...chatRequestFiles().keys()].filter((file) => file.startsWith("lib/chatbot/knowledge/")), []);
});

test("the conversation store uses the chat repository only", () => {
  const source = read("lib/chatbot/session.ts");
  assert.match(source, /import \{ repos \} from "@\/lib\/data";/);
  const uses = source.replace(/^import .*$/gm, "").match(/\brepos\b[^\s(]*/g) ?? [];
  assert.ok(uses.length > 0);
  for (const use of uses) assert.match(use, /^repos\.chat\./);
});

test("the Knowledge reader hands out its read methods and nothing else", () => {
  const source = read("lib/data/knowledge-reader.ts");
  const uses = source.replace(/^import .*$/gm, "").match(/\brepos\b[^\s(]*/g) ?? [];
  assert.deepEqual(uses.sort(), ["repos.knowledge.all", "repos.knowledge.core", "repos.knowledge.embeddedCount", "repos.knowledge.nearest", "repos.knowledge.search"]);
  assert.doesNotMatch(source, /export \{|export \*/);
});

test("chat-kit has no storage: it imports only itself, ai-core and Node", () => {
  const src = join(ROOT, "packages/chat-kit/src");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && statSync(join(src, file)).isFile());
  for (const file of files) {
    for (const specifier of importsOf(readFileSync(join(src, file), "utf8"))) {
      assert.match(specifier, /^(\.{1,2}\/|@sahan-sac\/ai-core\/|node:|server-only$)/, `packages/chat-kit/src/${file} must not import ${specifier}`);
    }
  }
});

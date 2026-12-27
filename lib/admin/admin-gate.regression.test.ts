import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ts from "typescript";

// Regression guard for the first rule of AGENTS.md: a Server Action is a public endpoint, so each
// one checks the caller before anything else, and every /api/admin route does too. A new action or
// route without a check fails here, before a reviewer has to notice.

const GATES = /^(?:authorizeAction|hasPermission|require[A-Z]\w*)$/;
/** Used before anyone is signed in; each has its own token, secret or rate limit. */
const BEFORE_SIGN_IN = new Set(["auth.ts", "confirm-email.ts", "forgot-password.ts", "set-password.ts"]);

const parse = (path: string) => ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);

/** Every function of a file by name, exported or not. */
function functions(file: ts.SourceFile) {
  const found = new Map<string, { body: ts.Node; exported: boolean }>();
  for (const node of file.statements) {
    const exported = ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (ts.isFunctionDeclaration(node) && node.name && node.body) found.set(node.name.text, { body: node.body, exported });
    if (ts.isVariableStatement(node)) {
      for (const { name, initializer } of node.declarationList.declarations) if (ts.isIdentifier(name) && initializer) found.set(name.text, { body: initializer, exported });
    }
  }
  return found;
}

/** The names called inside `node`, in source order. */
function calls(node: ts.Node): string[] {
  const names: string[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isCallExpression(child)) names.push(ts.isPropertyAccessExpression(child.expression) ? child.expression.name.text : child.expression.getText());
    ts.forEachChild(child, walk);
  };
  walk(node);
  return names;
}

/** The first call an action awaits or returns: a check that comes later is too late. */
function firstAwaited(node: ts.Node): string | undefined {
  let first: string | undefined;
  const walk = (child: ts.Node) => {
    if (first) return;
    if ((ts.isAwaitExpression(child) || ts.isReturnStatement(child)) && child.expression && ts.isCallExpression(child.expression)) {
      first = child.expression.expression.getText();
      return;
    }
    ts.forEachChild(child, walk);
  };
  walk(node);
  return first;
}

function gated(name: string, all: ReturnType<typeof functions>, seen = new Set<string>()): boolean {
  const fn = all.get(name);
  if (!fn || seen.has(name)) return false;
  seen.add(name);
  const first = firstAwaited(fn.body);
  return first !== undefined && (GATES.test(first) || gated(first, all, seen));
}

test("every admin Server Action checks the caller before it does anything", () => {
  const dir = join(process.cwd(), "lib/actions");
  let checked = 0;
  const open: string[] = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !BEFORE_SIGN_IN.has(file))) {
    const file = parse(join(dir, name));
    if (!/^["']use server["']/.test(file.statements[0]?.getText() ?? "")) continue;
    const all = functions(file);
    for (const [fn, { exported }] of all) {
      if (!exported) continue;
      checked++;
      if (!gated(fn, all)) open.push(`${name}: ${fn}`);
    }
  }
  assert.ok(checked > 100, `only ${checked} actions found: the scan is broken`);
  assert.deepEqual(open, []);
});

test("every /api/admin route checks a permission", () => {
  const root = join(process.cwd(), "app/api/admin");
  const helper = readFileSync(join(root, "ai/suggestions/gate.ts"), "utf8");
  const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith("route.ts"));
  assert.ok(routes.length > 15);
  assert.match(helper, /hasPermission\(/);
  const open = routes.filter((path) => !calls(parse(join(root, path))).some((name) => GATES.test(name) || name === "openSuggestion"));
  assert.deepEqual(open, []);
});

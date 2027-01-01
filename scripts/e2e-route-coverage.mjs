// Fails when an app route (page.tsx / route.ts) is not requested by any e2e spec:
//   pnpm e2e:coverage
// A spec "requests" a route when one of its string or template literals that
// starts with "/" matches the route's path. `${…}` in a template matches any
// segments, and a route's [param] segments are filled with a sample value, so
// `/api/cron/${job}` covers every /api/cron/* route a loop requests. A
// toHaveURL(/regex/) assertion counts too (a route reached by a click).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const routeFile = /^(page|route)\.(tsx?|jsx?)$/;

function routes(dir = "app", parts = []) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      // (group) folders are not in the URL; _private and @slot folders are not routes.
      if (entry.name.startsWith("_") || entry.name.startsWith("@")) continue;
      const segment = /^\(.*\)$/.test(entry.name) ? [] : [entry.name];
      found.push(...routes(join(dir, entry.name), [...parts, ...segment]));
    } else if (routeFile.test(entry.name)) {
      found.push(`/${parts.join("/")}`);
    }
  }
  return found;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const literals = [];

function specPatterns() {
  const patterns = [];
  for (const file of readdirSync("e2e").filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(join("e2e", file), "utf8");
    for (const [, literal] of source.matchAll(/["'`](\/[^"'`\s]*)["'`]/g)) {
      const path = literal.split(/[?#]/)[0];
      literals.push(path);
      const body = path.split(/\$\{[^}]*\}/).map(escape).join(".+");
      patterns.push(new RegExp(`^${body}/?$`));
    }
    // A route reached by clicking counts when the spec asserts it: toHaveURL(/…/).
    for (const [, regex] of source.matchAll(/toHaveURL\(\s*\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+)\/[a-z]*/g)) {
      patterns.push(new RegExp(regex));
    }
  }
  return patterns;
}

// Sample value for a [param], [...param] or [[...param]] segment.
const sample = (route) => route.replace(/\[\[?(\.\.\.)?[^\]]+\]\]?/g, "e2e-sample");

// The route as a pattern, for a spec that requests a concrete URL (/preview/updates).
const routePattern = (route) =>
  new RegExp(`^${route.split(/(\[\[?\.{0,3}[^\]]+\]\]?)/).map((part, i) => (i % 2 ? (part.includes("...") ? ".+" : "[^/]+") : escape(part))).join("")}/?$`);

const patterns = specPatterns();
const missing = [...new Set(routes())].sort().filter((route) => {
  const url = sample(route);
  const own = routePattern(route);
  return !patterns.some((pattern) => pattern.test(url) || pattern.test(route)) && !literals.some((path) => own.test(path));
});

if (missing.length > 0) {
  console.error(`Routes no e2e spec requests (${missing.length}):\n${missing.map((route) => `  ${route}`).join("\n")}`);
  process.exit(1);
}
console.log("Every app route is requested by an e2e spec.");

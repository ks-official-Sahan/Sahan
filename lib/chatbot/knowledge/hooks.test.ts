import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Each change to an original must sync the Knowledge inside its own transaction.
// Server Actions need a request to run, so this reads their source: every
// withTx block that writes an original must hold a syncKnowledge call.

const ROOT = join(import.meta.dirname, "../../..");
const WRITES =
  /\btx\.(?:projects|experiences|services|skills|serviceGroups|skillGroups|posts|chatTraining|feedback)\.(create|update|updateIfUnchanged|updateMany|delete|deleteMany|setStatus|setRoleLine)\(|\btx\.trash\.restore\(|\btx\.contentBlocks\.publishDraft\(/;
/** Nothing public changes: order, the Featured mark, an avatar, or a new group that is still empty. */
const EXEMPT = /\btx\.projects\.update\(id, \{ featured|\btx\.(?:serviceGroups|skillGroups)\.create\(/;

/** The bodies of the functions in `source`, split at top-level function starts. */
const functionsOf = (source: string) => source.split(/\n(?=(?:export )?(?:async )?function )/);

for (const file of ["works", "blog", "chatbot", "feedback", "trash"].map((name) => `lib/actions/${name}.ts`).concat("lib/cms/service.ts")) {
  test(`${file}: every write to an original syncs the Knowledge with tx`, () => {
    const writers = functionsOf(readFileSync(join(ROOT, file), "utf8")).filter((body) => WRITES.test(body) && !EXEMPT.test(body));
    assert.ok(writers.length > 0);
    for (const body of writers) assert.match(body, /await syncKnowledge\(tx, /, body.slice(0, 80));
  });
}

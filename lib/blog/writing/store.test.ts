import assert from "node:assert/strict";
import { test } from "node:test";

import type { WritingSectionRow } from "@/lib/data/writing";

import { outlineAudit } from "./store";

test("audit rows hold the headings, but only their number when a source is private", () => {
  const sections = [{ heading: "Project Falcon" }] as WritingSectionRow[];
  assert.deepEqual(outlineAudit({ version: 2, sections, sources: [{ kind: "work", id: "1" }] }), { version: 2, headings: ["Project Falcon"] });
  const hidden = outlineAudit({ version: 2, sections, sources: [{ kind: "privateRepository", id: "1" }] });
  assert.deepEqual(hidden, { version: 2, sectionCount: 1 });
});

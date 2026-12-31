import assert from "node:assert/strict";
import { test } from "node:test";

import { FIRST_STATE, type StandbyState } from "@/lib/db/active";
import type { NeonBudget } from "@/lib/neon/budget";

import { nextStep, type Usage } from "./decide";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const usage = (level: NeonBudget["level"], hold = false, at = NOW): Usage => ({ at, budget: { level, hold, used: { compute: 0, transfer: 0, storage: 0 }, storageFull: false } });
const copied = (hoursAgo: number): StandbyState => ({ ...FIRST_STATE, copy: { at: NOW - hoursAgo * HOUR, rows: 1 } });
const onBackup: StandbyState = { ...copied(1), active: "backup", since: NOW - 10 * HOUR };

const CASES: [string, StandbyState, Usage | null, Usage | null, string][] = [
  ["the first run copies", FIRST_STATE, null, null, "copy"],
  ["a copy from today is enough", copied(19), usage("normal"), usage("normal"), "none"],
  ["a day later it copies again", copied(21), usage("normal"), usage("normal"), "copy"],
  ["it copies every 6 hours once the primary runs low", copied(7), usage("save"), usage("normal"), "copy"],
  ["and not more often", copied(5), usage("stop"), usage("normal"), "none"],
  ["95% switches", copied(1), usage("stop", true), usage("normal"), "switch"],
  ["95% switches without a report of the standby", copied(1), usage("stop", true), null, "switch"],
  ["never to a standby that is as full", copied(1), usage("stop", true), usage("stop", true), "none"],
  ["on the standby it stays while the primary is full", onBackup, usage("stop", true), usage("normal"), "none"],
  ["a report from before the switch does not count", onBackup, usage("normal", false, onBackup.since - 1), usage("normal"), "none"],
  ["it goes back when the primary has room", onBackup, usage("normal"), usage("normal"), "switch"],
  ["it waits for real room, so it never swings back and forth", onBackup, usage("save"), usage("normal"), "none"],
  ["a running switch is left alone", { ...copied(30), switching: { to: "backup", at: NOW - 60_000 } }, usage("stop", true), null, "none"],
  ["a dead switch is recovered", { ...copied(30), switching: { to: "backup", at: NOW - 3 * 60_000 } }, null, null, "recover"],
];

for (const [name, state, primary, backup, expected] of CASES) test(name, () => assert.equal(nextStep(state, { primary, backup }, NOW), expected));

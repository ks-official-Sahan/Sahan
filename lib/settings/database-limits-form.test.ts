import assert from "node:assert/strict";
import { test } from "node:test";

import { FALLBACK_AREAS, parseDatabaseLimitsForm } from "@/lib/settings/database-limits-form";
import { getSettingDefault } from "@/lib/settings/schema";

/** The form as the browser posts it with the defaults: a checked box posts "on", an unchecked one nothing. */
function form(values: Record<string, string | null> = {}) {
  const all: Record<string, string | null> = {
    "compute.enabled": "on",
    "compute.savePercent": "70",
    "compute.stopPercent": "80",
    "transfer.enabled": "on",
    "transfer.savePercent": "70",
    "transfer.stopPercent": "80",
    "storage.enabled": "on",
    "storage.warnPercent": "90",
    pace: "on",
    ...Object.fromEntries(FALLBACK_AREAS.map((area) => [`fallbacks.${area}`, "on"])),
    ...values,
  };
  const data = new FormData();
  for (const [name, value] of Object.entries(all)) if (value !== null) data.set(name, value);
  return data;
}

test("the form with the defaults reads back as the defaults", () => {
  assert.deepEqual(parseDatabaseLimitsForm(form()), { ok: true, value: getSettingDefault("database.limits") });
});

test("an unchecked box is off, and only that one", () => {
  const result = parseDatabaseLimitsForm(form({ "transfer.enabled": null, pace: null, "fallbacks.chat": null, "compute.stopPercent": "94" }));
  assert.ok(result.ok);
  assert.equal(result.value.transfer.enabled, false);
  assert.equal(result.value.compute.enabled, true);
  assert.equal(result.value.compute.stopPercent, 94);
  assert.equal(result.value.pace, false);
  assert.deepEqual(result.value.fallbacks, { chat: false, forms: true, email: true, jobs: true, feeds: true, pages: true });
});

test("a refused value names its own input", () => {
  const atHold = parseDatabaseLimitsForm(form({ "compute.stopPercent": "95" }));
  assert.deepEqual(atHold, { ok: false, fieldErrors: { "compute.stopPercent": "Use 94 or less." } });

  const order = parseDatabaseLimitsForm(form({ "transfer.savePercent": "85" }));
  assert.deepEqual(order, { ok: false, fieldErrors: { "transfer.stopPercent": "Must be higher than the saving level." } });

  const empty = parseDatabaseLimitsForm(form({ "storage.warnPercent": "", "compute.savePercent": "7.5" }));
  assert.deepEqual(empty, { ok: false, fieldErrors: { "storage.warnPercent": "Enter a whole number.", "compute.savePercent": "Enter a whole number." } });
});

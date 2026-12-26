import assert from "node:assert/strict";
import { test } from "node:test";

import { isFullForUpload, overCapAccounts, targetOf, type Measurement } from "./figures";
import { usageView, type UsageRow } from "./view";

const GB = 1000 ** 3;
const AT = new Date("2026-12-26T02:32:00Z");
const TRIED = new Date("2026-12-27T02:32:00Z");
const nothing = { used: null, limit: null };
const plan = { plan: "Free", lastUpdated: "2026-12-25", storage: { used: 2 * GB, limit: null }, bandwidth: { used: 5, limit: 50 }, transformations: nothing, objects: nothing, credits: { used: 20, limit: 25 } };

function row(provider: string, options: { extra?: Partial<UsageRow>; measurement?: Partial<Measurement>; problem?: string } = {}): UsageRow {
  const settings: Record<string, string> = provider === "cloudinary" ? { cloudName: "demo" } : { bucket: "files" };
  const target = targetOf(settings);
  return {
    id: provider,
    name: `My ${provider}`,
    provider,
    settings,
    hints: {},
    storageCapBytes: null,
    creditCap: null,
    measuredAt: options.measurement ? AT : null,
    measuredBytes: options.measurement ? 2 * GB : null,
    measurement: options.measurement ? { target, objects: null, cloudinary: null, r2: null, ...options.measurement } : null,
    measurementState: options.problem ? { target, triedAt: TRIED.toISOString(), listing: null, problem: options.problem, r2Problem: null } : null,
    ...options.extra,
  };
}
const view = (rows: UsageRow[], recorded: Record<string, number> = {}) => usageView({ rows, environment: [], recorded });

test("recorded and measured storage each say where they come from, and measured storage its time", () => {
  const [account] = view([row("s3", { measurement: { objects: 4 } })], { s3: GB });
  assert.deepEqual(account!.recorded, { value: GB, source: "Recorded here", at: null, unavailable: null });
  assert.deepEqual(account!.measured, { value: 2 * GB, source: "Reported by provider", at: AT, unavailable: null });
  assert.equal(account!.usedBytes, 2 * GB);
});

test("an account with no files holds zero recorded bytes, but measured storage is never zero when it is not known", () => {
  const [never, refused] = view([row("s3"), row("r2", { problem: "not-permitted" })]);
  assert.equal(never!.recorded.value, 0);
  assert.equal(never!.measured.value, null);
  assert.match(never!.measured.unavailable!, /Not measured yet/);
  assert.equal(refused!.measured.value, null);
  assert.match(refused!.measured.unavailable!, /may not list/);
});

test("the last figures stay with their time when the latest try failed, and the reason is given", () => {
  const [account] = view([row("s3", { measurement: { objects: 4 }, problem: "unavailable" })]);
  assert.deepEqual([account!.measured.value, account!.measured.at], [2 * GB, AT]);
  assert.equal(account!.lastTry?.at.getTime(), TRIED.getTime());
  assert.match(account!.lastTry!.problem!, /did not answer/);
});

test("a partly done listing is shown as in progress, not as the total", () => {
  const target = targetOf({ bucket: "files" });
  const state = { target, triedAt: TRIED.toISOString(), listing: { continuationToken: "t", bytes: 7, objects: 1 }, problem: null, r2Problem: null };
  const [account] = view([row("s3", { extra: { measurementState: state } })]);
  assert.equal(account!.measured.value, null);
  assert.deepEqual(account!.listing, { bytes: 7, objects: 1 });
});

test("the state follows the caps: warning from 80%, full from 95%, by the larger figure", () => {
  const at = (storageCapBytes: number, recorded: number) => view([row("s3", { measurement: {}, extra: { storageCapBytes } })], { s3: recorded })[0]!;
  assert.equal(at(10 * GB, 1).state, "ok");
  assert.equal(at(2.5 * GB, 1).state, "warning");
  assert.equal(at(10 * GB, 9.5 * GB).state, "full");
  const [credits] = view([row("cloudinary", { measurement: { cloudinary: plan }, extra: { creditCap: 25 } })]);
  assert.deepEqual([credits!.state, credits!.reason], ["warning", "credits"]);
});

test("Cloudinary's plan figures are reported by the provider", () => {
  const [account] = view([row("cloudinary", { measurement: { cloudinary: plan } })]);
  assert.equal(account!.cloudinary?.plan, "Free");
  assert.deepEqual(account!.cloudinary?.credits, { value: 20, limit: 25, source: "Reported by provider", at: AT, unavailable: null });
  assert.equal(account!.cloudinary?.transformations.value, null);
  assert.equal(account!.cloudinary?.transformations.unavailable, "Not reported by Cloudinary.");
  assert.equal(account!.creditNote, null);
});

test("without reported credits the credit cap cannot be enforced, and the account says so", () => {
  const [account] = view([row("cloudinary", { measurement: { cloudinary: { ...plan, credits: nothing } }, extra: { creditCap: 25 } })]);
  assert.equal(account!.state, "ok");
  assert.match(account!.creditNote!, /cannot be enforced/);
  assert.match(view([row("cloudinary", { extra: { creditCap: 25 } })])[0]!.creditNote!, /not enforced until/);
});

test("R2 shows account-wide figures against the free allowance, with Cloudflare's note", () => {
  const r2 = { at: AT.toISOString(), storage: { bytes: 3 * GB, objects: 9 }, operations: { classA: 960_000, classB: 100, free: 3, unknown: 2 } };
  const [account] = view([row("r2", { measurement: { r2 }, extra: { hints: { analyticsToken: "abcd" } } })]);
  assert.deepEqual(account!.r2?.storage, { value: 3 * GB, limit: 10 * GB, source: "Reported by provider", at: AT, unavailable: null, nearLimit: false });
  assert.deepEqual([account!.r2?.classA.limit, account!.r2?.classA.nearLimit], [1_000_000, true]);
  assert.deepEqual([account!.r2?.classB.limit, account!.r2?.classB.nearLimit], [10_000_000, false]);
  assert.equal(account!.r2?.unknownOperations.value, 2);
  assert.match(account!.r2!.note, /not billing figures/);
  assert.equal(account!.state, "ok", "operations are a warning only");
  assert.doesNotMatch(JSON.stringify(account), /abcd/);
});

test("R2 without an analytics token says what to add; other services have no such part", () => {
  const [r2, s3] = view([row("r2", { measurement: {} }), row("s3")]);
  assert.match(r2!.r2!.classA.unavailable!, /analytics token/);
  assert.equal(s3!.r2, null);
  assert.equal(s3!.cloudinary, null);
});

test("an environment account shows recorded storage, and says to import it for the rest; an imported one is listed once", () => {
  const environment = [
    { id: "cloudinary", provider: "cloudinary" as const, capBytes: null },
    { id: "env-r2", provider: "r2" as const, capBytes: 10 * GB },
  ];
  const accounts = usageView({ rows: [row("cloudinary")], environment, recorded: { "env-r2": 9.6 * GB } });
  assert.deepEqual(accounts.map(({ id, origin }) => [id, origin]), [["cloudinary", "panel"], ["env-r2", "environment"]]);
  const env = accounts[1]!;
  assert.equal(env.recorded.value, 9.6 * GB);
  assert.equal(env.state, "full");
  assert.equal(env.measured.value, null);
  for (const text of [env.measured.unavailable, env.r2?.storage.unavailable]) assert.match(text!, /[Ii]mport/);
});

test("full for new uploads: by the larger figure, with the new file, by credits, and never without a cap", () => {
  const account = row("s3", { measurement: {}, extra: { storageCapBytes: 4 * GB } });
  const full = (recordedBytes: number, sizeBytes: number, of: UsageRow | null = account, capBytes: number | null = null) => isFullForUpload({ row: of, capBytes, recordedBytes, sizeBytes });
  assert.equal(full(0, GB), false);
  assert.equal(full(0, 1.9 * GB), true);
  assert.equal(full(3.8 * GB, 0), true);
  assert.equal(full(50 * GB, GB, row("s3")), false);
  assert.equal(full(0, 1, row("cloudinary", { measurement: { cloudinary: { ...plan, credits: { used: 24, limit: 25 } } }, extra: { creditCap: 25 } })), true);
  assert.equal(full(9.5 * GB, 0, null, 10 * GB), true);
  assert.equal(full(9.5 * GB, 0, null, null), false);
});

test("figures of a cloud or bucket the account no longer points at are not shown or counted", () => {
  const moved = row("s3", { measurement: {}, extra: { settings: { bucket: "other" }, storageCapBytes: GB } });
  const [account] = view([moved]);
  assert.equal(account!.measured.value, null);
  assert.equal(account!.state, "ok");
});

test("uploads skip an account from 95% of a cap, by the larger of recorded and measured storage", () => {
  const account = (id: string, source: "panel" | "environment" = "panel") => ({ id, source, capBytes: 100 });
  const accounts = [account("recorded"), account("measured"), account("room"), account("credits"), account("env", "environment")];
  const rows = new Map(
    [
      row("s3", { extra: { id: "recorded", storageCapBytes: 100 } }),
      row("s3", { extra: { id: "measured", storageCapBytes: 100, measuredBytes: 96 }, measurement: {} }),
      row("s3", { extra: { id: "room", storageCapBytes: 100, measuredBytes: 50 }, measurement: {} }),
      row("cloudinary", { extra: { id: "credits", creditCap: 20 }, measurement: { cloudinary: plan } }),
    ].map((each) => [each.id, each]),
  );
  const used = new Map([["recorded", 96], ["measured", 1], ["room", 50], ["env", 96]]);
  assert.deepEqual(Object.keys(overCapAccounts(accounts, rows, used, 1)).sort(), ["credits", "env", "measured", "recorded"]);
});

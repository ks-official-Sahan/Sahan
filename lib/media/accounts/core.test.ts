import assert from "node:assert/strict";
import { test } from "node:test";

import type { StorageAccount } from "@sahan-sac/media-kit/accounts";
import { credentialKeyId, openSecretSet, sealedKeyIds } from "@sahan-sac/media-kit/seal";

import { UniqueViolation } from "@/lib/data/errors";
import type { AccountFiles, MediaAccountRow } from "@/lib/data/media-accounts";

import type { ConnectionResult } from "./connection-test";
import {
  accountView,
  createAccount,
  importAccount,
  reencryptAccounts,
  removeAccount,
  revealField,
  setLimits,
  testAccount,
  updateAccount,
  type AccountActor,
  type AccountAuditEvent,
  type AccountDeps,
  type AccountTx,
} from "./core";

// Fake keys and values, written for this test. A canary must never reach a result, an audit row or a view.
const KEY = "k".repeat(40);
const OLD_KEY = "o".repeat(40);
const CANARY = "CANARY-secret-9876";
const NOW = new Date("2026-12-26T12:00:00Z");
const NONE: AccountFiles = { files: 0, trashed: 0, avatars: 0, moving: 0 };

const developer: AccountActor = { id: "u-dev", email: "dev@e2e.test", role: "DEVELOPER", sid: "s1", canReveal: true };
const owner: AccountActor = { id: "u-owner", email: "owner@e2e.test", role: "SUPER_ADMIN", sid: "s2", canReveal: false };

const R2 = { accountId: "a".repeat(32), bucket: "media", publicUrl: "https://cdn.example.com" };
const KEYS = { accessKeyId: "fake-access-id", secretAccessKey: CANARY };
const ENVIRONMENT: StorageAccount[] = [
  { id: "cloudinary", provider: "cloudinary", slot: 0, capBytes: null, readOnly: false, cloudName: "env-cloud", apiKey: "123456789", apiSecret: CANARY },
  { id: "env-r2", provider: "r2", slot: 1, capBytes: null, readOnly: true, region: "auto", endpoint: `https://${"b".repeat(32)}.r2.cloudflarestorage.com`, bucket: "env-media", publicUrl: "https://env.example.com", ...KEYS },
  { id: "env-s3", provider: "s3", slot: 2, capBytes: 5000, readOnly: false, region: "us-east-1", endpoint: "https://s3.us-east-1.amazonaws.com", bucket: "env-media", publicUrl: "https://env.example.com", ...KEYS },
];

function world(overrides: Partial<AccountDeps> = {}) {
  const state = {
    rows: new Map<string, MediaAccountRow>(),
    audit: [] as AccountAuditEvent[],
    files: new Map<string, AccountFiles>(),
    chains: new Map<string, string[]>(),
    order: [] as string[],
    tested: [] as StorageAccount[],
    answer: { passed: true } as ConnectionResult,
    duringTest: null as (() => void) | null,
    auditFails: false,
  };
  const get = async (id: string) => (state.rows.has(id) ? { ...state.rows.get(id)! } : null);
  const tx: AccountTx = {
    accounts: {
      list: async () => [...state.rows.values()].map((row) => ({ ...row })),
      get,
      create: async (account) => {
        if (state.rows.has(account.id)) throw new UniqueViolation();
        state.rows.set(account.id, { readOnly: false, storageCapBytes: null, creditCap: null, testedAt: null, testPassed: null, testFailedStep: null, measuredAt: null, measuredBytes: null, measurement: null, measurementState: null, updatedById: null, createdAt: NOW, updatedAt: NOW, ...account });
      },
      update: async (id, patch) => {
        const row = state.rows.get(id);
        if (row) state.rows.set(id, { ...row, ...patch });
        return Boolean(row);
      },
      replaceSealed: async (id, expected, sealed) => {
        const row = state.rows.get(id);
        if (row?.sealed !== expected) return false;
        state.rows.set(id, { ...row, sealed });
        return true;
      },
      lock: async (id) => (state.order.push("lock"), state.rows.has(id)),
      filesOf: async (id) => (state.order.push("count"), state.files.get(id) ?? NONE),
      remove: async (id) => (state.order.push("remove"), state.rows.delete(id)),
    },
    chains: {
      dropAccount: async (id) => void state.chains.forEach((ids, type) => state.chains.set(type, ids.filter((each) => each !== id))),
    },
    joinMainChain: async (id) => state.chains.get("main")?.push(id),
    audit: async (event) => {
      if (state.auditFails) throw new Error("no audit");
      state.audit.push(event);
    },
  };
  const deps: AccountDeps = {
    secret: KEY,
    requireStepUp: async () => ({ ok: true }),
    store: {
      get,
      transaction: async (fn) => {
        const [rows, audit] = [new Map(state.rows), [...state.audit]];
        try {
          return await fn(tx);
        } catch (error) {
          state.rows = rows;
          state.audit = audit;
          throw error;
        }
      },
    },
    test: async (account) => {
      state.tested.push(account);
      const hook = state.duringTest;
      state.duringTest = null;
      hook?.();
      return state.answer;
    },
    assertAddress: async (raw) => {
      if (raw.includes("private")) throw new Error("not public");
    },
    environment: ENVIRONMENT,
    now: () => NOW,
    ...overrides,
  };
  return { state, deps };
}
type World = ReturnType<typeof world>;

const create = (w: World, change: Partial<Parameters<typeof createAccount>[0]> = {}) =>
  createAccount({ actor: owner, id: "r2-main", name: "Main bucket", provider: "r2", settings: R2, secrets: KEYS, ...change }, w.deps);
const opened = (w: World, id = "r2-main", key = KEY) => openSecretSet([key], id, w.state.rows.get(id)!.sealed);
const actions = (w: World) => w.state.audit.map((event) => event.action);
const noCanary = (...values: unknown[]) => assert.equal(JSON.stringify(values).includes("CANARY"), false);

test("an account is saved sealed, tested, and audited with field names only; R2 starts with a decimal 10 GB cap", async () => {
  const w = world();
  const result = await create(w);
  assert.deepEqual(result, { ok: true, id: "r2-main", test: { passed: true } });
  const row = w.state.rows.get("r2-main")!;
  assert.deepEqual([row.name, row.settings, row.storageCapBytes, row.testPassed, row.testedAt], ["Main bucket", R2, 10_000_000_000, true, NOW]);
  assert.deepEqual(opened(w), KEYS);
  assert.equal(row.hints.secretAccessKey, "9876");
  assert.deepEqual(actions(w), ["media.account.created", "media.account.tested"]);
  assert.deepEqual(w.state.audit[0].meta?.fields, ["accessKeyId", "accountId", "bucket", "publicUrl", "secretAccessKey"]);
  noCanary(result, w.state.audit, row);
  assert.equal(JSON.stringify(w.state.audit).includes("9876"), false, "not even the hint");
});

test("other services start with no cap, and Cloudinary's single address is taken apart", async () => {
  const w = world();
  assert.equal((await create(w, { id: "cloud", provider: "cloudinary", settings: {}, secrets: { cloudinaryUrl: `cloudinary://123456789:${CANARY}@demo` } })).ok, true);
  const row = w.state.rows.get("cloud")!;
  assert.deepEqual([row.settings, row.storageCapBytes, opened(w, "cloud")], [{ cloudName: "demo" }, null, { apiKey: "123456789", apiSecret: CANARY }]);
  const bad = await create(w, { id: "cloud-2", provider: "cloudinary", settings: {}, secrets: { cloudinaryUrl: `https://${CANARY}` } });
  assert.equal(!bad.ok && bad.error, "invalid_fields");
  noCanary(bad, w.state.audit);
});

test("an account whose test failed is saved with the step that failed", async () => {
  const w = world();
  w.state.answer = { passed: false, step: "browser" };
  assert.deepEqual(await create(w), { ok: true, id: "r2-main", test: { passed: false, step: "browser" } });
  assert.deepEqual([w.state.rows.get("r2-main")?.testPassed, w.state.rows.get("r2-main")?.testFailedStep], [false, "browser"]);
});

test("the id: valid, free in the panel, not an environment account's, and not named by files that remain", async () => {
  const w = world();
  const invalid = await create(w, { id: "Not An Id" });
  assert.deepEqual(!invalid.ok && invalid.error === "invalid_fields" && invalid.problems.map((problem) => problem.field), ["id"]);
  assert.deepEqual(await create(w, { id: "cloudinary" }), { ok: false, error: "environment_id" });
  for (const files of [{ ...NONE, files: 1 }, { ...NONE, trashed: 1 }, { ...NONE, avatars: 1 }, { ...NONE, moving: 1 }]) {
    w.state.files.set("r2-main", files);
    assert.deepEqual(await create(w), { ok: false, error: "in_use", files });
  }
  w.state.files.clear();
  assert.equal(w.state.rows.size + w.state.audit.length + w.state.tested.length, 0);
  await create(w);
  assert.deepEqual(await create(w, { name: "Second" }), { ok: false, error: "id_taken" });
  assert.equal(w.state.rows.get("r2-main")?.name, "Main bucket");
});

test("wrong fields and refused addresses are named, never quoted", async () => {
  const w = world();
  const wrong = await create(w, { settings: { ...R2, bucket: "CANARY!" }, secrets: { accessKeyId: "fake-access-id" } });
  assert.deepEqual(!wrong.ok && wrong.error === "invalid_fields" && wrong.problems.map((problem) => problem.field), ["bucket", "secretAccessKey"]);
  const short = await create(w, { secrets: { ...KEYS, accessKeyId: "short" } });
  assert.deepEqual(!short.ok && short.error === "invalid_fields" && short.problems.map((problem) => problem.field), ["accessKeyId"]);
  const nameless = await create(w, { name: "  " });
  assert.deepEqual(!nameless.ok && nameless.error === "invalid_fields" && nameless.problems[0].field, "name");
  assert.deepEqual(await create(w, { settings: { ...R2, publicUrl: "https://private.example" } }), { ok: false, error: "address_refused", field: "publicUrl" });
  noCanary(wrong, short);
  assert.equal(w.state.rows.size, 0);
});

test("the step-up window comes first: refused, nothing is read, tested or written", async () => {
  const touched: string[] = [];
  const base = world({ requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  const deps: AccountDeps = { ...base.deps, store: { get: async () => (touched.push("get"), null), transaction: async () => assert.fail("no transaction") }, assertAddress: async () => void touched.push("address"), test: async () => assert.fail("no test") };
  const refused = { ok: false, error: "step_up_needed" };
  const id = "r2-main";
  const results = [
    await createAccount({ actor: developer, id, name: "x", provider: "r2", settings: R2, secrets: KEYS }, deps),
    await importAccount({ actor: developer, id: "cloudinary" }, deps),
    await updateAccount({ actor: developer, id, name: "x" }, deps),
    await setLimits({ actor: developer, id, readOnly: true }, deps),
    await testAccount({ actor: developer, id }, deps),
    await revealField({ actor: developer, id, field: "accessKeyId" }, deps),
    await removeAccount({ actor: developer, id, typedName: "x" }, deps),
    await reencryptAccounts({ actor: developer }, deps),
  ];
  for (const result of results) assert.deepEqual(result, refused);
  assert.deepEqual(touched, []);
});

test("with no sealing key, saving is off; making an account read-only and removing it still work", async () => {
  const w = world();
  await create(w);
  const deps = { ...w.deps, secret: undefined };
  const off = { ok: false, error: "key_unavailable", reason: "missing" };
  assert.deepEqual(await createAccount({ actor: owner, id: "b", name: "b", provider: "r2", settings: R2, secrets: KEYS }, deps), off);
  assert.deepEqual(await updateAccount({ actor: owner, id: "r2-main", secrets: KEYS }, deps), off);
  assert.deepEqual(await setLimits({ actor: owner, id: "r2-main", readOnly: true }, deps), { ok: true });
  assert.deepEqual(await removeAccount({ actor: owner, id: "r2-main", typedName: "Main bucket" }, deps), { ok: true, takesOver: "nothing" });
});

test("a new name keeps the credentials and the passed test", async () => {
  const w = world();
  await create(w);
  const before = w.state.rows.get("r2-main")!;
  assert.deepEqual(await updateAccount({ actor: owner, id: "r2-main", name: " Photos ", settings: { ...R2 }, secrets: { accessKeyId: "" } }, w.deps), { ok: true, id: "r2-main", test: null });
  const after = w.state.rows.get("r2-main")!;
  assert.deepEqual([after.name, after.sealed, after.testPassed, w.state.tested.length], ["Photos", before.sealed, true, 1]);
  assert.deepEqual(w.state.audit.at(-1)?.meta, { fields: ["name"] });
  assert.deepEqual(await updateAccount({ actor: owner, id: "gone", name: "x" }, w.deps), { ok: false, error: "not_found" });
});

test("a changed setting or credential clears the earlier pass, and the new test decides", async () => {
  for (const change of [{ settings: { ...R2, bucket: "media-2" } }, { secrets: KEYS }]) {
    const w = world();
    await create(w);
    w.state.answer = { passed: false, step: "write" };
    let during: MediaAccountRow | undefined;
    w.state.duringTest = () => (during = w.state.rows.get("r2-main"));
    await updateAccount({ actor: owner, id: "r2-main", ...change }, w.deps);
    assert.deepEqual([during?.testPassed, during?.testedAt], [null, null], "it takes no uploads while the new test runs");
    assert.equal(w.state.rows.get("r2-main")?.testPassed, false);
  }
});

test("replacing credentials: a super admin enters the full set, a developer may keep the rest", async () => {
  const w = world();
  await create(w);
  const partly = await updateAccount({ actor: owner, id: "r2-main", secrets: { accessKeyId: "new-access-id" } }, w.deps);
  assert.deepEqual(!partly.ok && partly.error === "invalid_fields" && partly.problems, [{ field: "secretAccessKey", message: "is required" }]);
  assert.equal(opened(w).accessKeyId, "fake-access-id");
  assert.equal((await updateAccount({ actor: developer, id: "r2-main", secrets: { accessKeyId: "new-access-id" } }, w.deps)).ok, true);
  assert.deepEqual(opened(w), { accessKeyId: "new-access-id", secretAccessKey: CANARY });
  assert.deepEqual(w.state.audit.at(-2)?.meta, { fields: ["accessKeyId"] });
  noCanary(partly, w.state.audit);
});

test("figures of the old bucket go when the account points at another one, and stay for a new credential", async () => {
  const w = world();
  await create(w);
  const figures = { measuredBytes: 9, measuredAt: NOW, measurement: {}, measurementState: {} };
  const change = async (input: { settings?: Record<string, string>; secrets?: Record<string, string> }) => {
    w.state.rows.set("r2-main", { ...w.state.rows.get("r2-main")!, ...figures });
    assert.equal((await updateAccount({ actor: developer, id: "r2-main", ...input }, w.deps)).ok, true);
    return w.state.rows.get("r2-main")!.measuredBytes;
  };
  assert.equal(await change({ secrets: { ...KEYS, accessKeyId: "fake-access-id-2" } }), 9);
  assert.equal(await change({ settings: { ...R2, bucket: "media-2" } }), null);
});

test("a changed address needs every secret again, also from a developer and also the optional one", async () => {
  const w = world();
  await create(w, { secrets: { ...KEYS, analyticsToken: "fake-analytics-token" } });
  const settings = { ...R2, publicUrl: "https://new.example.com" };
  const all = ["accessKeyId", "secretAccessKey", "analyticsToken"];
  for (const actor of [owner, developer]) {
    assert.deepEqual(await updateAccount({ actor, id: "r2-main", settings }, w.deps), { ok: false, error: "secrets_needed", fields: all });
    assert.deepEqual(await updateAccount({ actor, id: "r2-main", settings, secrets: KEYS }, w.deps), { ok: false, error: "secrets_needed", fields: ["analyticsToken"] });
  }
  assert.equal((await updateAccount({ actor: developer, id: "r2-main", settings, secrets: { ...KEYS, analyticsToken: "new-analytics-token" } }, w.deps)).ok, true);
  assert.equal(w.state.rows.get("r2-main")?.settings.publicUrl, "https://new.example.com");
  assert.equal((await updateAccount({ actor: developer, id: "r2-main", settings: { ...settings, publicUrl: "https://new.example.com/" } }, w.deps)).ok, true, "a trailing slash is the same address");
});

test("another R2 account id is a changed address", async () => {
  const w = world();
  await create(w);
  const result = await updateAccount({ actor: developer, id: "r2-main", settings: { ...R2, accountId: "c".repeat(32) } }, w.deps);
  assert.deepEqual(result, { ok: false, error: "secrets_needed", fields: ["accessKeyId", "secretAccessKey"] });
});

test("an endpoint that appears on an S3 account is a changed address", async () => {
  const w = world();
  const settings = { region: "us-east-1", bucket: "media", publicUrl: "https://cdn.example.com" };
  await create(w, { id: "s3-main", provider: "s3", settings });
  const result = await updateAccount({ actor: developer, id: "s3-main", settings: { ...settings, endpoint: "https://s3.other.example" } }, w.deps);
  assert.equal(!result.ok && result.error, "secrets_needed");
});

test("saved credentials that do not open are replaced by a full set only", async () => {
  const w = world();
  await createAccount({ actor: owner, id: "r2-main", name: "n", provider: "r2", settings: R2, secrets: KEYS }, { ...w.deps, secret: OLD_KEY });
  assert.deepEqual(await updateAccount({ actor: developer, id: "r2-main", secrets: { accessKeyId: "new-access-id" } }, w.deps), { ok: false, error: "unreadable" });
  assert.deepEqual(await testAccount({ actor: owner, id: "r2-main" }, w.deps), { ok: false, error: "unreadable" });
  assert.equal((await updateAccount({ actor: developer, id: "r2-main", secrets: KEYS }, w.deps)).ok, true);
  assert.deepEqual(opened(w), KEYS);
});

test("a test result is not given to credentials saved while it ran", async () => {
  const w = world();
  await create(w);
  const before = w.state.audit.length;
  w.state.duringTest = () => w.state.rows.set("r2-main", { ...w.state.rows.get("r2-main")!, sealed: "{}", testPassed: null });
  assert.deepEqual(await testAccount({ actor: owner, id: "r2-main" }, w.deps), { ok: false, error: "changed" });
  assert.equal(w.state.rows.get("r2-main")?.testPassed, null);
  assert.equal(w.state.audit.length, before);
  // The same for a save: it stands, and the account stays untested.
  const other = world();
  other.state.duringTest = () => other.state.rows.set("r2-main", { ...other.state.rows.get("r2-main")!, settings: { bucket: "other" } });
  assert.deepEqual(await create(other), { ok: true, id: "r2-main", test: null });
  assert.equal(other.state.rows.get("r2-main")?.testPassed, null);
});

test("read-only and caps are set, cleared and audited with their old and new values", async () => {
  const w = world();
  await create(w);
  const set = (change: object) => setLimits({ actor: owner, id: "r2-main", ...change }, w.deps);
  assert.deepEqual(await set({ readOnly: true, storageCapBytes: null }), { ok: true });
  assert.deepEqual([w.state.rows.get("r2-main")?.readOnly, w.state.rows.get("r2-main")?.storageCapBytes, w.state.rows.get("r2-main")?.testPassed], [true, null, true]);
  assert.deepEqual([w.state.audit.at(-1)?.before, w.state.audit.at(-1)?.after], [{ readOnly: false, storageCapBytes: 10_000_000_000 }, { readOnly: true, storageCapBytes: null }]);
  for (const bad of [{ storageCapBytes: 0 }, { storageCapBytes: 1.5 }, { creditCap: -1 }, { creditCap: Number.POSITIVE_INFINITY }, { creditCap: 25 }]) {
    const result = await set(bad);
    assert.equal(!result.ok && result.error, "invalid_fields", JSON.stringify(bad));
  }
  await create(w, { id: "cloud", provider: "cloudinary", settings: { cloudName: "demo" }, secrets: { apiKey: "123456789", apiSecret: CANARY } });
  assert.deepEqual(await setLimits({ actor: owner, id: "cloud", creditCap: 25 }, w.deps), { ok: true });
});

test("a developer reveals one value, after its audit row; a super admin never", async () => {
  const w = world();
  await create(w);
  const reveal = (actor: AccountActor, field = "secretAccessKey") => revealField({ actor, id: "r2-main", field }, w.deps);
  assert.deepEqual(await reveal(owner), { ok: false, error: "not_allowed" });
  assert.deepEqual(await reveal(developer), { ok: true, value: CANARY });
  assert.deepEqual([w.state.audit.at(-1)?.action, w.state.audit.at(-1)?.meta], ["media.account.revealed", { field: "secretAccessKey" }]);
  assert.deepEqual(await reveal(developer, "analyticsToken"), { ok: false, error: "not_saved" });
  assert.deepEqual(await reveal(developer, "constructor"), { ok: false, error: "not_saved" });
  noCanary(w.state.audit);
  w.state.auditFails = true;
  assert.deepEqual(await reveal(developer), { ok: false, error: "unexpected" });
});

test("a removal is refused while files, trash or avatars are on the account, with the counts", async () => {
  const w = world();
  await create(w);
  w.state.chains.set("main", ["r2-main", "b"]);
  w.state.order.length = 0;
  const remove = (typedName = "Main bucket") => removeAccount({ actor: owner, id: "r2-main", typedName }, w.deps);
  assert.deepEqual(await remove("main bucket"), { ok: false, error: "typed_mismatch" });
  for (const files of [{ ...NONE, files: 3 }, { ...NONE, trashed: 2 }, { ...NONE, avatars: 1 }, { ...NONE, moving: 1 }]) {
    w.state.files.set("r2-main", files);
    assert.deepEqual(await remove(), { ok: false, error: "in_use", files });
  }
  assert.deepEqual([w.state.rows.size, w.state.chains.get("main")], [1, ["r2-main", "b"]]);
  w.state.files.clear();
  w.state.order.length = 0;
  assert.deepEqual(await remove(), { ok: true, takesOver: "nothing" });
  assert.deepEqual(w.state.order, ["lock", "count", "remove"], "the lock comes before the count");
  assert.deepEqual([w.state.rows.size, w.state.chains.get("main")], [0, ["b"]]);
  assert.deepEqual(w.state.audit.at(-1)?.meta, { provider: "r2", fields: ["accessKeyId", "secretAccessKey"] });
  assert.deepEqual(await remove(), { ok: false, error: "not_found" });
});

test("a failed audit row undoes the change", async () => {
  const w = world();
  await create(w);
  w.state.auditFails = true;
  await assert.rejects(removeAccount({ actor: owner, id: "r2-main", typedName: "Main bucket" }, w.deps));
  await assert.rejects(create(w, { id: "second" }));
  assert.deepEqual([...w.state.rows.keys()], ["r2-main"]);
});

test("an environment account is imported under its id, also while its files name that id", async () => {
  const w = world();
  w.state.files.set("cloudinary", { files: 9, trashed: 1, avatars: 0, moving: 0 });
  const result = await importAccount({ actor: owner, id: "cloudinary", name: "Old cloud" }, w.deps);
  assert.deepEqual(result, { ok: true, id: "cloudinary", test: { passed: true } });
  assert.deepEqual([w.state.rows.get("cloudinary")?.settings, opened(w, "cloudinary")], [{ cloudName: "env-cloud" }, { apiKey: "123456789", apiSecret: CANARY }]);
  assert.deepEqual(await importAccount({ actor: owner, id: "cloudinary" }, w.deps), { ok: false, error: "id_taken" });
  assert.deepEqual(await importAccount({ actor: owner, id: "unknown" }, w.deps), { ok: false, error: "not_found" });
  assert.equal(actions(w)[0], "media.account.imported");
  noCanary(result, w.state.audit);
});

test("an imported bucket keeps its settings, cap and read-only state, and the test sees the same account", async () => {
  const w = world();
  await importAccount({ actor: owner, id: "env-r2" }, w.deps);
  await importAccount({ actor: owner, id: "env-s3" }, w.deps);
  const [r2, s3] = [w.state.rows.get("env-r2")!, w.state.rows.get("env-s3")!];
  assert.deepEqual([r2.name, r2.settings.accountId, r2.readOnly, r2.storageCapBytes], ["env-r2", "b".repeat(32), true, 10_000_000_000]);
  assert.deepEqual([s3.settings, s3.readOnly, s3.storageCapBytes], [{ region: "us-east-1", bucket: "env-media", publicUrl: "https://env.example.com" }, false, 5000]);
  const place = (account: StorageAccount) => account.provider !== "cloudinary" && [account.endpoint, account.bucket, account.publicUrl, account.secretAccessKey];
  assert.deepEqual(w.state.tested.map(place), ENVIRONMENT.slice(1).map(place));
});

test("removing an imported account says that the environment takes over", async () => {
  const w = world();
  await importAccount({ actor: owner, id: "cloudinary" }, w.deps);
  assert.deepEqual(await removeAccount({ actor: owner, id: "cloudinary", typedName: "cloudinary" }, w.deps), { ok: true, takesOver: "environment" });
});

test("after a key change every account is sealed again, once; a developer's work only", async () => {
  const w = world();
  await createAccount({ actor: owner, id: "old", name: "n", provider: "r2", settings: R2, secrets: KEYS }, { ...w.deps, secret: OLD_KEY });
  await createAccount({ actor: owner, id: "lost", name: "n", provider: "r2", settings: R2, secrets: KEYS }, { ...w.deps, secret: "x".repeat(40) });
  await create(w);
  const deps = { ...w.deps, previousSecret: OLD_KEY };
  assert.deepEqual(await reencryptAccounts({ actor: owner }, deps), { ok: false, error: "not_allowed" });
  const result = await reencryptAccounts({ actor: developer }, deps);
  assert.deepEqual(result, { ok: true, resealed: ["old"], current: ["r2-main"], unreadable: ["lost"], changed: [] });
  assert.deepEqual([opened(w, "old"), w.state.rows.get("old")?.testPassed], [KEYS, true]);
  assert.deepEqual(sealedKeyIds(w.state.rows.get("old")!.sealed), [credentialKeyId(KEY), credentialKeyId(KEY)]);
  const events = w.state.audit.length;
  assert.deepEqual(await reencryptAccounts({ actor: developer }, deps), { ok: true, resealed: [], current: ["old", "r2-main"], unreadable: ["lost"], changed: [] });
  assert.equal(w.state.audit.length, events);
  noCanary(result, w.state.audit);
});

test("the page sees which fields are saved; hints only for a developer; never the sealed text", async () => {
  const w = world();
  await create(w);
  const row = w.state.rows.get("r2-main")!;
  const [forOwner, forDeveloper] = [accountView(row, false), accountView(row, true)];
  assert.deepEqual(forOwner.secrets.map((field) => [field.name, field.saved, field.hint]), [["accessKeyId", true, null], ["secretAccessKey", true, null], ["analyticsToken", false, null]]);
  assert.equal(forDeveloper.secrets[1].hint, "9876");
  assert.equal(JSON.stringify([forOwner, forDeveloper]).includes(row.sealed), false);
  assert.equal("sealed" in forOwner || "hints" in forOwner, false);
  noCanary(forOwner, forDeveloper);
});

test("an account joins the Main upload chain when it passes, not again while it keeps passing", async () => {
  const w = world();
  w.state.chains.set("main", ["other"]);
  w.state.answer = { passed: false, step: "write" };
  await create(w);
  assert.deepEqual(w.state.chains.get("main"), ["other"]);
  w.state.answer = { passed: true };
  await testAccount({ actor: owner, id: "r2-main" }, w.deps);
  assert.deepEqual(w.state.chains.get("main"), ["other", "r2-main"]);
  // Taken out by hand: a repeated test or new credentials do not put it back.
  w.state.chains.set("main", ["other"]);
  await testAccount({ actor: owner, id: "r2-main" }, w.deps);
  await updateAccount({ actor: owner, id: "r2-main", secrets: { accessKeyId: "AKIANEWNEW", secretAccessKey: `${CANARY}-new` } }, w.deps);
  assert.equal(w.state.rows.get("r2-main")?.testPassed, true);
  assert.deepEqual(w.state.chains.get("main"), ["other"]);
});

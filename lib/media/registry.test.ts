import assert from "node:assert/strict";
import { test } from "node:test";

import { sealSecretSet } from "@sahan-sac/media-kit/seal";

import { accountById, accountFetch, buildRegistry, registryReader, type PanelAccount } from "./registry";

const KEY = "k".repeat(40);
const OTHER_KEY = "z".repeat(40);
const env = {
  CLOUDINARY_CLOUD_NAME: "env-cloud",
  CLOUDINARY_API_KEY: "env-key",
  CLOUDINARY_API_SECRET: "env-SECRET",
  MEDIA_ACCOUNT_1_ID: "env-second",
  MEDIA_ACCOUNT_1_PROVIDER: "cloudinary",
  MEDIA_ACCOUNT_1_CLOUDINARY_URL: "cloudinary://key2:SECRET2@env-cloud-two",
};
const row = (id: string, change: Partial<PanelAccount> = {}, key = KEY): PanelAccount => ({
  id,
  provider: "cloudinary",
  settings: { cloudName: `${id}-cloud` },
  sealed: sealSecretSet(key, id, { apiKey: "panel-key", apiSecret: "panel-SECRET" }),
  readOnly: false,
  storageCapBytes: null,
  testPassed: true,
  ...change,
});
const build = (rows: PanelAccount[], secret: string | undefined = KEY, previousSecret?: string) => buildRegistry({ rows, secret, previousSecret, env });
const ids = (accounts: readonly { id: string }[]) => accounts.map((account) => account.id);

test("with no panel account, environment accounts serve their files and take new ones, with no key set", () => {
  const registry = buildRegistry({ rows: [], secret: undefined, env });
  assert.deepEqual(ids(registry.accounts), ["cloudinary", "env-second"]);
  assert.deepEqual(ids(registry.uploads), ["cloudinary", "env-second"]);
  assert.deepEqual(registry.accounts.map((account) => account.source), ["environment", "environment"]);
  assert.deepEqual(registry.problems, []);
});

test("a usable panel account takes every new file, and environment accounts keep their own files", () => {
  const registry = build([row("panel-a"), row("panel-b", { storageCapBytes: 5000 })]);
  assert.deepEqual(ids(registry.uploads), ["panel-a", "panel-b"]);
  assert.deepEqual(ids(registry.accounts), ["panel-a", "panel-b", "cloudinary", "env-second"]);
  assert.equal(registry.accounts[0].source, "panel");
  assert.equal(registry.accounts[1].capBytes, 5000);
});

test("panel accounts that are untested, failed their test or are read-only leave new files to the environment", () => {
  const registry = build([row("untested", { testPassed: null }), row("failed", { testPassed: false }), row("paused", { readOnly: true })]);
  assert.deepEqual(ids(registry.uploads), ["cloudinary", "env-second"]);
  assert.deepEqual(ids(registry.accounts), ["untested", "failed", "paused", "cloudinary", "env-second"]);
});

test("an untested account takes no files beside a usable one", () => {
  assert.deepEqual(ids(build([row("untested", { testPassed: null }), row("panel-a")]).uploads), ["panel-a"]);
});

test("an imported account replaces the environment account of the same id", () => {
  const registry = build([row("cloudinary")]);
  assert.deepEqual(ids(registry.accounts), ["cloudinary", "env-second"]);
  assert.equal(registry.accounts[0].source, "panel");
  assert.deepEqual(ids(registry.uploads), ["cloudinary"]);
});

test("an imported account that has not passed its test leaves its files to its environment twin, a read-only one does not", () => {
  const uploads = (change: Partial<PanelAccount>, key?: string) => build([row("cloudinary", change, key)]).uploads.map((account) => [account.id, account.source]);
  const twin = ["cloudinary", "environment"];
  const second = ["env-second", "environment"];
  assert.deepEqual(uploads({ testPassed: false }), [twin, second]);
  assert.deepEqual(uploads({ testPassed: null }), [twin, second]);
  assert.deepEqual(uploads({ readOnly: true }), [second]);
  assert.deepEqual(uploads({ readOnly: true, testPassed: null }), [second]);
  assert.deepEqual(uploads({ readOnly: true }, OTHER_KEY), [second], "also when its saved credentials do not open");
});

test("one id is one account in the list that serves files: the panel's", () => {
  const { accounts } = build([row("cloudinary", { testPassed: false })]);
  assert.deepEqual(accounts.map((account) => [account.id, account.source]), [["cloudinary", "panel"], ["env-second", "environment"]]);
});

test("a file taken by the environment twin is looked up with the twin's credentials", () => {
  assert.equal(accountById(build([row("cloudinary", { testPassed: false })]), "cloudinary")?.source, "environment");
  assert.equal(accountById(build([row("cloudinary", { readOnly: true })]), "cloudinary")?.source, "panel");
  assert.equal(accountById(build([row("cloudinary", { testPassed: false }), row("panel-a")]), "cloudinary")?.source, "panel", "a usable panel account: the twin takes nothing");
  assert.equal(accountById(build([]), "gone"), null);
});

test("an account whose credentials do not open is a named problem, and the environment stands", () => {
  const registry = build([row("cloudinary", {}, OTHER_KEY), row("panel-a", {}, OTHER_KEY)]);
  assert.deepEqual(ids(registry.accounts), ["cloudinary", "env-second"]);
  assert.equal(registry.accounts[0].source, "environment");
  assert.deepEqual(ids(registry.uploads), ["cloudinary", "env-second"]);
  assert.equal(registry.problems.length, 2);
  assert.match(registry.problems[1], /panel-a.*MEDIA_CREDENTIALS_KEY/);
});

test("the previous key still opens an account during a rotation", () => {
  assert.deepEqual(ids(build([row("panel-a", {}, OTHER_KEY)], KEY, OTHER_KEY).uploads), ["panel-a"]);
});

test("damaged rows are problems by field, never an error or a value", () => {
  const registry = build([
    row("no-json", { sealed: "not json CANARY" }),
    row("null-json", { sealed: "null" }),
    row("bad-settings", { settings: { cloudName: "CANARY/../x" } }),
    row("null-settings", { settings: null as unknown as Record<string, string> }),
    row("panel-a"),
  ]);
  assert.deepEqual(ids(registry.uploads), ["panel-a"]);
  assert.equal(registry.problems.length, 4);
  assert.match(registry.problems[2], /bad-settings.*cloudName/);
  assert.equal(JSON.stringify(registry.problems).includes("CANARY"), false);
});

test("there is no limit on the number of panel accounts", () => {
  const registry = build(Array.from({ length: 25 }, (_, index) => row(`panel-${index}`)));
  assert.equal(registry.uploads.length, 25);
  assert.deepEqual(registry.uploads.map((account) => account.slot), Array.from({ length: 25 }, (_, index) => index));
});

function reader(rows: () => Promise<PanelAccount[]>) {
  const state = { now: 0, loads: 0, failures: 0 };
  const registry = registryReader({
    load: async () => {
      state.loads += 1;
      return { rows: await rows(), secret: KEY };
    },
    env,
    onUnreadable: () => void (state.failures += 1),
    now: () => state.now,
  });
  return { state, registry };
}

test("the accounts are read once for a short time, then again, so other servers follow a change", async () => {
  let rows = [row("panel-a")];
  const { state, registry } = reader(async () => rows);
  await Promise.all([registry.read(), registry.read()]);
  rows = [row("panel-b")];
  assert.deepEqual(ids((await registry.read()).uploads), ["panel-a"]);
  assert.equal(state.loads, 1);
  state.now += 5_000;
  assert.deepEqual(ids((await registry.read(2_000)).uploads), ["panel-b"], "a caller may ask for a fresher copy");
  rows = [row("panel-c")];
  state.now += 60_000;
  assert.deepEqual(ids((await registry.read()).uploads), ["panel-c"]);
});

test("a drop makes the next read see the change at once", async () => {
  let rows = [row("panel-a")];
  const { registry } = reader(async () => rows);
  await registry.read();
  rows = [];
  registry.drop();
  assert.deepEqual(ids((await registry.read()).uploads), ["cloudinary", "env-second"]);
});

test("when the database cannot be read the environment accounts work, and the next read asks again", async () => {
  let down = true;
  const { state, registry } = reader(async () => {
    if (down) throw new Error("no database");
    return [row("panel-a")];
  });
  assert.deepEqual(ids((await registry.read()).uploads), ["cloudinary", "env-second"]);
  assert.equal(state.failures, 1);
  down = false;
  assert.deepEqual(ids((await registry.read()).uploads), ["panel-a"]);
});

test("a panel bucket is reached through the guarded fetch: a private host is refused, a redirect too", async () => {
  const bucket = (endpoint: string, publicUrl = "https://cdn.example.com") =>
    build([
      row("s3-main", {
        provider: "s3",
        settings: { region: "us-east-1", endpoint, bucket: "media", publicUrl },
        sealed: sealSecretSet(KEY, "s3-main", { accessKeyId: "fake-id", secretAccessKey: "fake-secret" }),
      }),
    ]).uploads[0];
  const reached: string[] = [];
  const answer = (status: number) =>
    (async (url: string) => {
      reached.push(url);
      return new Response(null, { status });
    }) as unknown as typeof fetch;

  await assert.rejects(accountFetch(bucket("https://127.0.0.1"), answer(200))("https://127.0.0.1/media/x"));
  await assert.rejects(accountFetch(bucket("https://1.1.1.1", "https://127.0.0.2"), answer(200))("https://127.0.0.2/x"));
  assert.deepEqual(reached, []);
  await assert.rejects(accountFetch(bucket("https://1.1.1.1"), answer(302))("https://1.1.1.1/media/x"), /redirect/);
});

test("an environment account keeps the plain fetch", () => {
  const plain = (async () => new Response()) as unknown as typeof fetch;
  assert.equal(accountFetch(build([]).accounts[0], plain), plain);
});

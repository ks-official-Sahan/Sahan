import assert from "node:assert/strict";
import { test } from "node:test";

import { bucketApiBase, type BucketAccount } from "./accounts";
import { ACCOUNT_FIELDS, buildStorageAccount, type AccountInput } from "./build-account";

const base = { slot: 1, capBytes: null, readOnly: false };
const cloudinary: AccountInput = { ...base, id: "cld-main", provider: "cloudinary", settings: { cloudName: "demo-cloud" }, secrets: { apiKey: "123456789012345", apiSecret: "fake-SECRET-1" } };
const r2: AccountInput = {
  ...base,
  id: "r2-main",
  provider: "r2",
  settings: { accountId: "0123456789abcdef0123456789abcdef", bucket: "media", publicUrl: "https://media.example.com/" },
  secrets: { accessKeyId: "fake-key-id", secretAccessKey: "fake-SECRET-2" },
};
const s3: AccountInput = {
  ...base,
  id: "s3-main",
  provider: "s3",
  settings: { region: "eu-west-1", bucket: "archive", publicUrl: "https://cdn.example.com/archive" },
  secrets: { accessKeyId: "fake-key-id", secretAccessKey: "fake-SECRET-3" },
};

const problemsOf = (input: AccountInput) => {
  const result = buildStorageAccount(input);
  assert.equal(result.ok, false);
  return result.ok ? [] : result.problems;
};
const fieldsOf = (input: AccountInput) => problemsOf(input).map((problem) => problem.field);

test("a Cloudinary account is built from its cloud name, key and secret", () => {
  assert.deepEqual(buildStorageAccount({ ...cloudinary, slot: 3, capBytes: 1000, readOnly: true }), {
    ok: true,
    account: { id: "cld-main", provider: "cloudinary", slot: 3, capBytes: 1000, readOnly: true, cloudName: "demo-cloud", apiKey: "123456789012345", apiSecret: "fake-SECRET-1" },
  });
});

test("an R2 account gets its endpoint from the Cloudflare account id", () => {
  const result = buildStorageAccount(r2);
  assert.ok(result.ok);
  const account = result.account as BucketAccount;
  assert.equal(account.endpoint, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  assert.equal(account.region, "auto");
  assert.equal(account.publicUrl, "https://media.example.com");
});

test("an AWS S3 account needs a region only; any other S3 service takes its endpoint", () => {
  const aws = buildStorageAccount(s3);
  assert.ok(aws.ok);
  assert.equal(bucketApiBase(aws.account as BucketAccount), "https://archive.s3.eu-west-1.amazonaws.com");
  const other = buildStorageAccount({ ...s3, settings: { ...s3.settings, endpoint: "https://ref.storage.example.co/storage/v1/s3/" } });
  assert.ok(other.ok);
  assert.equal(bucketApiBase(other.account as BucketAccount), "https://ref.storage.example.co/storage/v1/s3/archive");
});

test("the optional R2 analytics token is accepted and never put on the account", () => {
  const result = buildStorageAccount({ ...r2, secrets: { ...r2.secrets, analyticsToken: "fake-TOKEN" } });
  assert.ok(result.ok);
  assert.equal(JSON.stringify(result.account).includes("fake-TOKEN"), false);
});

test("every missing required field is named at once", () => {
  assert.deepEqual(fieldsOf({ ...cloudinary, settings: {}, secrets: {} }), ["cloudName", "apiKey", "apiSecret"]);
  assert.deepEqual(fieldsOf({ ...s3, settings: {}, secrets: { accessKeyId: "  " } }), ["region", "bucket", "publicUrl", "accessKeyId", "secretAccessKey"]);
});

test("wrong values are refused by field", () => {
  assert.deepEqual(fieldsOf({ ...cloudinary, id: "Not An Id" }), ["id"]);
  assert.deepEqual(fieldsOf({ ...cloudinary, provider: "ftp" }), ["provider"]);
  assert.deepEqual(fieldsOf({ ...cloudinary, provider: "constructor" }), ["provider"]);
  assert.deepEqual(fieldsOf({ ...cloudinary, settings: { cloudName: "demo/../other" } }), ["cloudName"]);
  assert.deepEqual(fieldsOf({ ...r2, settings: { ...r2.settings, accountId: "short" } }), ["accountId"]);
  assert.deepEqual(fieldsOf({ ...s3, settings: { ...s3.settings, endpoint: "http://storage.example.com" } }), ["endpoint"]);
  assert.deepEqual(fieldsOf({ ...s3, settings: { ...s3.settings, publicUrl: "https://user:pass@cdn.example.com" } }), ["publicUrl"]);
  assert.deepEqual(fieldsOf({ ...s3, settings: { ...s3.settings, region: "EU West", bucket: "No_Good" } }), ["region", "bucket"]);
  assert.deepEqual(fieldsOf({ ...s3, settings: { ...s3.settings, bucket: 12 as unknown as string } }), ["bucket"]);
  assert.deepEqual(fieldsOf({ ...s3, capBytes: 0 }), ["capBytes"]);
});

test("a field the provider does not have is refused, so a secret never lands in the settings", () => {
  assert.deepEqual(fieldsOf({ ...s3, settings: { ...s3.settings, secretAccessKey: "fake-SECRET-3" } }), ["secretAccessKey"]);
  assert.deepEqual(fieldsOf({ ...cloudinary, secrets: { ...cloudinary.secrets, analyticsToken: "x" } }), ["analyticsToken"]);
});

test("a problem never repeats the value", () => {
  const problems = problemsOf({ ...s3, secrets: { accessKeyId: "fake-key-id", secretAccessKey: "CANARY with space" }, settings: { ...s3.settings, endpoint: "ftp://CANARY" } });
  assert.deepEqual(problems.map((problem) => problem.field), ["endpoint", "secretAccessKey"]);
  assert.equal(JSON.stringify(problems).includes("CANARY"), false);
});

test("the credentials are the secret fields; the cloud name, bucket and addresses are settings", () => {
  const secret = (provider: keyof typeof ACCOUNT_FIELDS) => ACCOUNT_FIELDS[provider].filter((field) => field.secret).map((field) => field.name);
  assert.deepEqual(secret("cloudinary"), ["apiKey", "apiSecret"]);
  assert.deepEqual(secret("r2"), ["accessKeyId", "secretAccessKey", "analyticsToken"]);
  assert.deepEqual(secret("s3"), ["accessKeyId", "secretAccessKey"]);
});

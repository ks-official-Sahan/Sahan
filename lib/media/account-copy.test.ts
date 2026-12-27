import assert from "node:assert/strict";
import { test } from "node:test";

import { fieldsOf, gigabytes, idFrom, readCap, refusalText, serviceOf, sizeText } from "@/components/admin/media/accounts/account-copy";

test("a service decides the endpoint field; the stored provider stays s3", () => {
  const names = (service: Parameters<typeof fieldsOf>[0]) => fieldsOf(service).map((field) => field.name);
  assert.ok(!names("aws").includes("endpoint"));
  assert.equal(fieldsOf("other").find((field) => field.name === "endpoint")?.required, true);
  assert.equal(names("cloudinary")[0], "cloudinaryUrl");
  assert.equal(serviceOf("s3", { region: "auto", endpoint: "https://s3.example.com" }), "other");
  assert.equal(serviceOf("s3", { region: "us-east-1" }), "aws");
});

test("caps: blank is none, a wrong amount is refused, and GB are decimal both ways", () => {
  assert.equal(readCap(" ", "GB"), null);
  assert.equal(readCap("10", "GB"), 10 * 1000 ** 3);
  for (const wrong of ["0", "-1", "ten", "1e300"]) assert.equal(readCap(wrong, "GB"), undefined, wrong);
  assert.equal(readCap("25", "credits"), 25);
  assert.equal(gigabytes(10 * 1000 ** 3), "10");
  assert.deepEqual([sizeText(0), sizeText(999), sizeText(1500), sizeText(2_500_000_000)], ["0 B", "999 B", "2 KB", "2.5 GB"]);
});

test("an id made from a name is valid", () => {
  assert.equal(idFrom("  My R2 bucket! "), "my-r2-bucket");
  assert.match(idFrom("a".repeat(31) + " b"), /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/);
});

test("a refusal names its fields and its counts", () => {
  assert.deepEqual(refusalText({ ok: false, error: "secrets_needed", fields: ["apiKey"] }).fields, { apiKey: "Enter this again: the address changed." });
  assert.equal(refusalText({ ok: false, error: "in_use", files: { files: 2, trashed: 1, avatars: 0, moving: 0 } }).text, "This account id is in use by 2 files, 1 file in the trash.");
});

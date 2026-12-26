import assert from "node:assert/strict";
import { test } from "node:test";

import { accountOptions } from "./account-options";
import { librarySearch, readLibraryParams } from "./library-params";

const read = (search: string) => readLibraryParams(new URLSearchParams(search));

test("a filtered view reads back from its own address", () => {
  const { params, invalid } = read("q=%20logo%20&kind=AUDIO&origin=SITE&account=my-cloud");
  assert.equal(invalid, null);
  assert.deepEqual(params, { q: "logo", kind: "AUDIO", origin: "SITE", account: "my-cloud" });
  assert.equal(librarySearch(params), "q=logo&kind=AUDIO&origin=SITE&account=my-cloud");
  assert.equal(librarySearch(read("").params), "");
});

test("a value that is not a filter is named and left out", () => {
  for (const [search, name] of [["kind=image", "kind"], ["origin=ELSE", "origin"], ["account=Bad%20Id", "account"], [`account=${"a".repeat(80)}`, "account"]]) {
    const { params, invalid } = read(search);
    assert.equal(invalid, name);
    assert.deepEqual(params, { q: "", kind: undefined, origin: undefined, account: undefined });
  }
});

test("accounts: the panel's by name, the environment's by id, then ids only files still name", () => {
  assert.deepEqual(
    accountOptions({
      panel: [{ id: "cloudinary", name: "Main cloud" }],
      configured: [{ id: "cloudinary", source: "environment" }, { id: "bucket", source: "environment" }],
      inFiles: ["bucket", "gone", "cloudinary"],
    }),
    [{ id: "cloudinary", name: "Main cloud" }, { id: "bucket", name: "bucket" }, { id: "gone", name: "gone" }]
  );
});

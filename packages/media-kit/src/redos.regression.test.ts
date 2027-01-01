import assert from "node:assert/strict";
import { test } from "node:test";

import { newObjectKey, parseObjectListing } from "./bucket";

/** Runs in well under a second when linear; the old patterns needed seconds to minutes. */
function quick(run: () => unknown) {
  const started = performance.now();
  run();
  assert.ok(performance.now() - started < 1000);
}

test("a listing and a folder parse as before", () => {
  const listing = parseObjectListing(
    "<R><IsTruncated>false</IsTruncated><Contents><Key>a/b.png</Key><Size>3</Size></Contents><Contents><Key>c</Key></Contents><CommonPrefixes><Prefix>a/</Prefix></CommonPrefixes></R>"
  );
  assert.deepEqual(listing.objects.map((object) => [object.key, object.bytes]), [["a/b.png", 3], ["c", 0]]);
  assert.deepEqual(listing.prefixes, ["a/"]);
  assert.match(newObjectKey("//a/b//", "png"), /^a\/b\/\d{4}\//);
});

test("repeated input does not stall them", () => {
  quick(() => parseObjectListing("<Contents>a".repeat(30_000)));
  quick(() => parseObjectListing("<CommonPrefixes>a".repeat(30_000)));
  quick(() => newObjectKey(`${"/".repeat(100_000)}a${"/".repeat(100_000)}b`, "png"));
});

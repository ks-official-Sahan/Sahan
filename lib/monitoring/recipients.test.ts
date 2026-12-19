import assert from "node:assert/strict";
import { test } from "node:test";

import { alertRecipients } from "./recipients";

test("configured addresses and developers are merged, each address once", () => {
  assert.deepEqual(alertRecipients(["ops@example.com"], ["Ops@Example.com", "dev@example.com"]), ["ops@example.com", "dev@example.com"]);
});

test("blank entries are dropped and nobody at all is an empty list", () => {
  assert.deepEqual(alertRecipients(["", "  "], []), []);
});

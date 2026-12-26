import assert from "node:assert/strict";
import { test } from "node:test";

import { sealSecretSet } from "@sahan-sac/media-kit/seal";

import { mediaKeyStatus } from "./key-status";

const [now, before, lost] = ["n", "b", "l"].map((letter) => letter.repeat(32));
const row = (id: string, key: string) => ({ id, sealed: sealSecretSet(key, id, { apiKey: "12345678" }) });

test("names the accounts that need the previous key and the ones no key opens", () => {
  const rows = [row("a", now), row("b", before), row("c", lost), { id: "damaged", sealed: "" }];
  assert.deepEqual(mediaKeyStatus(rows, now, before), { keyProblem: null, previousShort: false, removable: false, needsPrevious: ["b"], unopenable: ["c", "damaged"] });
  assert.deepEqual(mediaKeyStatus(rows, now, undefined).unopenable, ["b", "c", "damaged"]);
});

test("the previous key can go once nothing needs it, and a missing current key says nothing else", () => {
  assert.equal(mediaKeyStatus([row("a", now)], now, before).removable, true);
  assert.equal(mediaKeyStatus([row("a", now)], now, undefined).removable, false);
  assert.equal(mediaKeyStatus([row("a", now)], now, "short").previousShort, true);
  assert.deepEqual(mediaKeyStatus([row("a", now)], undefined, before), { keyProblem: "missing", previousShort: false, removable: false, needsPrevious: [], unopenable: [] });
});

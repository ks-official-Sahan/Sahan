import assert from "node:assert/strict";
import { test } from "node:test";

import { priceText, usdPerMillion } from "./prices-format";

test("a small price keeps its digits: 0.0375 is not shown as $0.04 or $0.00", () => {
  assert.equal(usdPerMillion(0.0375), "$0.0375");
  assert.equal(usdPerMillion(0.0001), "$0.0001");
});

test("two decimals at least, and trailing zeros trimmed past two", () => {
  assert.equal(usdPerMillion(0.1), "$0.10");
  assert.equal(usdPerMillion(4), "$4.00");
  assert.equal(usdPerMillion(0.5), "$0.50");
  assert.equal(usdPerMillion(1.25), "$1.25");
});

test("free tier is labelled; a changed or unknown price is not", () => {
  assert.equal(priceText({ input: 0, output: 0 }, true), "Free tier");
  assert.equal(priceText({ input: 0, output: 0 }, true, true), "$0.00 in / $0.00 out");
  assert.equal(priceText(null, true), "Unknown");
  assert.equal(priceText({ input: 0.1, output: 0.5 }), "$0.10 in / $0.50 out");
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { initialsOf } from "./initials";

test("initials are the first and last word, whole graphemes, without suffixes", () => {
  const cases: Array<[string, string]> = [
    ["Jane Doe", "JD"],
    ["Jo", "J"],
    ["Aleksandra Maria Wiśniewska-Kowalczyk", "AW"],
    ["Christopher Montgomery III", "CM"],
    ["👩‍🚀 Ada", "👩‍🚀A"],
    ["李小龍", "李"],
    ["  ", "?"],
  ];
  for (const [name, expected] of cases) assert.equal(initialsOf(name), expected, name);
});

import assert from "node:assert/strict";
import test from "node:test";

import { MySkills } from "@/contents/skills";

import { contrast, readableBrand } from "./brand-color";

test("a colour that already reads is kept as it is", () => {
  assert.equal(readableBrand("#E44D26", "dark"), "#e44d26");
});

test("a colour close to its surface moves until it reads", () => {
  assert.notEqual(readableBrand("#20232A", "dark"), "#20232a");
  assert.ok(contrast(readableBrand("#F1E05A", "light"), "#dcdcd7") >= 3);
});

test("every bundled skill reads at 3:1 in both themes", () => {
  for (const { skills } of MySkills.tabs.categories) {
    for (const { name, baseColor } of skills) {
      assert.ok(contrast(readableBrand(baseColor.light, "light"), "#dcdcd7") >= 3, `${name} light`);
      assert.ok(contrast(readableBrand(baseColor.dark, "dark"), "#26272a") >= 3, `${name} dark`);
    }
  }
});

test("anything but plain hex passes through", () => {
  assert.equal(readableBrand("rebeccapurple", "light"), "rebeccapurple");
});

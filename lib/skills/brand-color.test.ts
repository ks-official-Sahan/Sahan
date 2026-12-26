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

test("an opaque alpha part changes nothing", () => {
  assert.equal(readableBrand("#FE5F", "light"), readableBrand("#FE5", "light"));
  assert.equal(readableBrand("#F1E05AFF", "light"), readableBrand("#F1E05A", "light"));
});

test("anything but opaque hex passes through", () => {
  for (const color of ["rebeccapurple", "#fe58", "#f1e05a80", "#12345"]) assert.equal(readableBrand(color, "light"), color);
});

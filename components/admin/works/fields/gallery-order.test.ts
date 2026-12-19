import assert from "node:assert/strict";
import { test } from "node:test";

import { focusDirectionAfterMove, rowToFocusAfterRemove, swapItems } from "./gallery-order";

test("swapItems: swaps two neighbours and leaves the input alone", () => {
  const input = ["a", "b", "c", "d"];
  assert.deepEqual(swapItems(input, 0, 1), ["b", "a", "c", "d"]);
  assert.deepEqual(swapItems(input, 2, 1), ["a", "c", "b", "d"]);
  assert.deepEqual(input, ["a", "b", "c", "d"]);
});

test("focusDirectionAfterMove: keeps the direction away from the ends", () => {
  assert.equal(focusDirectionAfterMove(4, 1, "down"), "down");
  assert.equal(focusDirectionAfterMove(4, 2, "up"), "up");
});

test("focusDirectionAfterMove: at an end, focus the opposite button", () => {
  assert.equal(focusDirectionAfterMove(4, 3, "down"), "up");
  assert.equal(focusDirectionAfterMove(4, 0, "up"), "down");
  assert.equal(focusDirectionAfterMove(1, 0, "down"), "up");
});

test("pressing down three times on the first of four walks it to the last place", () => {
  const images = ["a", "b", "c", "d"];
  let index = 0;
  let list = images;
  for (let step = 0; step < 3; step++) {
    list = swapItems(list, index, index + 1);
    index += 1;
    assert.equal(focusDirectionAfterMove(list.length, index, "down"), index === 3 ? "up" : "down");
  }
  assert.deepEqual(list, ["b", "c", "d", "a"]);
  assert.equal(list[3], "a");
});

test("rowToFocusAfterRemove: the next row takes the removed one's place", () => {
  assert.equal(rowToFocusAfterRemove(3, 1), 1);
});

test("rowToFocusAfterRemove: removing the last row focuses the new last row", () => {
  assert.equal(rowToFocusAfterRemove(3, 3), 2);
});

test("rowToFocusAfterRemove: an emptied list has nothing to focus", () => {
  assert.equal(rowToFocusAfterRemove(0, 0), null);
});

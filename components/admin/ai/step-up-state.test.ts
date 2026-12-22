import assert from "node:assert/strict";
import { test } from "node:test";

import { createAsker, createTicket, secondsRemaining } from "./step-up-state";

test("ask resolves once: success, then a late cancel or repeat does nothing", async () => {
  let opened = 0;
  let closed = 0;
  const asker = createAsker(() => void opened++, () => void closed++);
  const first = asker.ask();
  const second = asker.ask();
  assert.equal(opened, 1, "a second ask while open does not open again");
  asker.finish(true);
  asker.finish(false);
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(closed, 1);
});

test("closing the dialog without success resolves false", async () => {
  const asker = createAsker(() => {}, () => {});
  const pending = asker.ask();
  asker.finish(false);
  assert.equal(await pending, false);
  assert.equal(asker.pending(), false);
});

test("a new ask after the first settled opens a new dialog", async () => {
  let opened = 0;
  const asker = createAsker(() => void opened++, () => {});
  const a = asker.ask();
  asker.finish(false);
  await a;
  const b = asker.ask();
  assert.equal(opened, 2);
  asker.finish(true);
  assert.equal(await b, true);
});

test("the ticket is requested only when asked for, and reused until forgotten", async () => {
  let begun = 0;
  const ticket = createTicket(async () => ({ ok: true as const, challengeId: `t${++begun}` }));
  assert.equal(begun, 0, "opening the dialog sends nothing");
  assert.deepEqual(await ticket.get(), { ok: true, challengeId: "t1" });
  assert.deepEqual(await ticket.get(), { ok: true, challengeId: "t1" });
  assert.equal(begun, 1);
  ticket.forget();
  assert.deepEqual(await ticket.get(), { ok: true, challengeId: "t2" });
  assert.equal(begun, 2);
});

test("concurrent gets share one request, and a refused request is not kept", async () => {
  let begun = 0;
  let answer: { ok: boolean; challengeId?: string; error?: string } = { ok: false, error: "limited" };
  const ticket = createTicket(async () => (begun++, answer as never));
  const [a, b] = await Promise.all([ticket.get(), ticket.get()]);
  assert.equal(begun, 1);
  assert.deepEqual(a, { ok: false, error: "limited" });
  assert.deepEqual(b, { ok: false, error: "limited" });
  answer = { ok: true, challengeId: "t9" };
  assert.deepEqual(await ticket.get(), { ok: true, challengeId: "t9" });
  assert.equal(begun, 2);
});

test("a forget during an open request keeps the old answer from being held", async () => {
  let release!: () => void;
  const ticket = createTicket(() => new Promise((resolve) => (release = () => resolve({ ok: true as const, challengeId: "late" }))));
  const pending = ticket.get();
  ticket.forget();
  release();
  await pending;
  let begun = 0;
  const again = createTicket(async () => (begun++, { ok: true as const, challengeId: "fresh" }));
  assert.deepEqual(await again.get(), { ok: true, challengeId: "fresh" });
  assert.equal(begun, 1);
});

test("seconds left come from the clock, not from counting ticks", () => {
  const deadline = 1_000_000 + 1800 * 1000;
  assert.equal(secondsRemaining(deadline, 1_000_000), 1800);
  assert.equal(secondsRemaining(deadline, 1_000_000 + 1500 * 1000), 300);
  assert.equal(secondsRemaining(deadline, deadline - 1), 1);
  assert.equal(secondsRemaining(deadline, deadline), 0);
  assert.equal(secondsRemaining(deadline, deadline + 5000), 0);
  assert.equal(secondsRemaining(null, 1_000_000), 0);
});

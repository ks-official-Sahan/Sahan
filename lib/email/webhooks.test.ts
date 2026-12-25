import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { DeliveryEvent } from "@sahan-sac/email-kit/tracking";

import { repos } from "@/lib/data";
import type { OutboxItem } from "@/lib/neon/outbox";
import { unseal } from "@/lib/neon/seal";
import { dbDown, plantStores, setNeonLevel, TEST_SECRET, type FakeRedis } from "@/lib/neon/test-fakes";

import { applyDeliveryEvents, MAX_WEBHOOK_BYTES, readCappedBody } from "./webhooks";

let redis: FakeRedis;
/** What the delivery table was asked to apply, and what it answers. */
let applied: DeliveryEvent[];
let answer: (event: DeliveryEvent) => Promise<boolean>;

beforeEach(async () => {
  ({ redis } = plantStores());
  await setNeonLevel("normal");
  applied = [];
  answer = async (event) => event.providerMessageId !== "unknown";
  repos.emailDeliveries.applyEvent = (event) => (applied.push(event), answer(event));
});

const event = (providerMessageId: string): DeliveryEvent => ({ provider: "resend", providerMessageId, status: "delivered", type: "email.delivered", at: new Date("2026-12-25T09:00:00.000Z") });

test("events are stored, and one that matches no delivery is still accepted", async () => {
  const response = await applyDeliveryEvents([event("m1"), event("unknown")], ["resend"]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: 2, matched: 1, queued: 0 });
  assert.equal(applied.length, 2);
});

test("while the database rests the events are queued and the provider hears 200", async () => {
  await setNeonLevel("stop");
  const response = await applyDeliveryEvents([event("m1"), event("m2")], ["resend", "brevo-api"]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: 2, matched: 0, queued: 2 });
  assert.deepEqual(applied, [], "the database was not asked");

  const items = redis.values("outbox").map((value) => unseal<OutboxItem>(value, TEST_SECRET));
  assert.deepEqual(items.map(({ writes }) => writes.map(([repo, method]) => `${repo}.${String(method)}`)), [["emailDeliveries.applyEvent"], ["emailDeliveries.applyEvent"]]);
  const [, , queuedEvent, providers] = items[0].writes[0] as unknown as [string, string, DeliveryEvent, string[]];
  assert.ok(queuedEvent.at instanceof Date, "the event time survives the queue");
  assert.equal(queuedEvent.providerMessageId, "m1");
  assert.deepEqual(providers, ["resend", "brevo-api"]);
});

test("with email switched off in the fallbacks the events go to the database at the stop level", async () => {
  await setNeonLevel("stop", { email: false });
  assert.deepEqual(await (await applyDeliveryEvents([event("m1")], ["resend"])).json(), { received: 1, matched: 1, queued: 0 });
});

test("a database that does not answer queues the event and everything after it", async () => {
  answer = () => Promise.reject(dbDown());
  const response = await applyDeliveryEvents([event("m1"), event("m2")], ["resend"]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: 2, matched: 0, queued: 2 });
  assert.equal(applied.length, 1, "the second event did not try the database again");
  assert.equal(redis.values("outbox").length, 2);
});

test("500 only when an event could be neither stored nor queued, so the provider sends it again", async () => {
  answer = () => Promise.reject(dbDown());
  redis.failure = new Error("fetch failed");
  assert.equal((await applyDeliveryEvents([event("m1")], ["resend"])).status, 500);

  // Resting, the queue refuses, the database answers: stored after all.
  await setNeonLevel("stop");
  answer = async () => true;
  const response = await applyDeliveryEvents([event("m1")], ["resend"]);
  assert.deepEqual(await response.json(), { received: 1, matched: 1, queued: 0 });

  // A write the database refuses is not queued: it would fail again later.
  redis.failure = null;
  await setNeonLevel("normal");
  answer = () => Promise.reject(new Error("invalid input value for enum"));
  assert.equal((await applyDeliveryEvents([event("m1")], ["resend"])).status, 500);
  assert.equal(redis.values("outbox").length, 0);
});

test("a body over the cap is refused before it is parsed", async () => {
  const body = (size: number) => new Request("http://localhost/api/webhooks/email/resend", { method: "POST", body: "x".repeat(size) });
  assert.equal(await readCappedBody(body(MAX_WEBHOOK_BYTES + 1)), null);
  assert.equal((await readCappedBody(body(10)))?.length, 10);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { forContentPublish, forPost, forSettings } from "@/lib/cache/plan";
import { TAGS } from "@/lib/cache/tags";
import type { ChangedEntity } from "@/lib/data/media-moves";
import { changedKnowledge, planFor } from "./refresh";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/test";
process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

const entity = (over: Partial<ChangedEntity>): ChangedEntity => ({ entity: "Post", id: "1", refresh: {}, ...over }) as ChangedEntity;

test("published content is refreshed, drafts are not", () => {
  const none = () => undefined;
  assert.deepEqual(planFor([entity({ refresh: { slug: "a", status: "DRAFT" } })], none), { tags: [], paths: [] });
  assert.deepEqual(new Set(planFor([entity({ refresh: { slug: "a", status: "PUBLISHED" } })], none).paths), new Set(forPost("a").paths));
  const block = entity({ entity: "ContentBlock", refresh: { pageSlug: "home", sectionSlug: "hero", status: "PUBLISHED" } });
  assert.deepEqual(new Set(planFor([block], none).tags), new Set(forContentPublish("home", { section: "hero" }).tags));
  assert.ok(planFor([entity({ entity: "Project" }), entity({ entity: "Feedback" })], none).tags.length > 0);
});

test("a moved address in the settings refreshes both copies of the settings", () => {
  const { tags } = planFor([entity({ entity: "Setting", id: "site" })], () => undefined);
  for (const tag of [...forSettings().tags, TAGS.settings]) assert.ok(tags.includes(tag), tag);
});

test("the sections of one page make its Knowledge again once", () => {
  const changed = [entity({ id: "p" }), entity({ entity: "ContentBlock", id: "b1", refresh: { pageSlug: "home" } }), entity({ entity: "ContentBlock", id: "b2", refresh: { pageSlug: "home" } }), entity({ entity: "User", id: "u" })];
  assert.deepEqual([...changedKnowledge(changed)], [["post", ["p"]], ["page", ["home"]]]);
});

test("the step route refuses a call without the cron secret, and a wrong body", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret-value-that-is-long-enough";
  try {
    const { POST } = await import("../../../app/api/cron/media-moves/step/route");
    const call = (authorization: string, body: string) => POST(new Request("http://localhost/api/cron/media-moves/step", { method: "POST", headers: { authorization }, body }));
    assert.equal((await call("Bearer wrong", "{}")).status, 401);
    assert.equal((await call(`Bearer ${process.env.CRON_SECRET}`, "not json")).status, 400);
    assert.equal((await call(`Bearer ${process.env.CRON_SECRET}`, '{"moveId":""}')).status, 400);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
  assert.match(readFileSync("app/api/cron/token-expiry/route.ts", "utf8"), /await kick\(\{\}\)/);
});

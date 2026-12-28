import assert from "node:assert/strict";
import { test } from "node:test";

import type { SourceOption } from "@sahan-sac/blog-kit/sources";

import type { BlogTopicRow } from "@/lib/data/blog-topics";

import { topicViews } from "./view";

test("sources get their names, one no longer listed is kept, and a private one never reaches the page", () => {
  const listed: SourceOption = { kind: "work", id: "p1", label: "Meto" };
  const topic = {
    id: "t1",
    title: "Title",
    notes: "",
    length: "medium",
    tone: "plain",
    state: "QUEUED",
    error: null,
    postId: null,
    sectionsDone: 0,
    sectionsTotal: 0,
    sources: [listed, { kind: "work", id: "p2" }, { kind: "lead", id: "secret-lead" }],
    internal: "not for the page",
  } as unknown as BlogTopicRow;
  const [view] = topicViews([topic], [listed]);

  assert.deepEqual(view.sources, [listed, { kind: "work", id: "p2", label: "Not listed right now" }]);
  assert.equal("internal" in view, false, "only the listed fields reach the page");
  assert.deepEqual(topicViews([], [listed]), []);
});

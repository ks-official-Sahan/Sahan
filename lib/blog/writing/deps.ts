import "server-only";

import { realBlogDeps } from "@sahan-sac/blog-kit/deps";

import { recordAiRun } from "@/lib/ai/activity/record";
import { blogAvailable } from "@/lib/ai/availability";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { repos } from "@/lib/data";

import type { PlanDeps } from "./core";
import { saveOutlineAs, type WritingActor } from "./store";

/** The live dependencies of planOutline, for the admin route and the Topic queue. */
export function planDeps(actor: WritingActor): PlanDeps {
  return {
    find: (id) => repos.writing.find(id),
    saveOutline: (session, sections) => saveOutlineAs(actor, session, { sections }, "post.outline.planned"),
    async ai(session) {
      const runtime = await loadAiRuntime("blog", { first: session.model });
      if (!blogAvailable(runtime)) return null;
      return realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve);
    },
    // The one place where chosen Post sources (session.sources) become text.
    sourcesText: async () => "",
  };
}

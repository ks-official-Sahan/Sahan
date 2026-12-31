import "server-only";

import { mergeGuidance } from "@sahan-sac/ai-core/guard";
import type { BlogSiteProfile } from "@sahan-sac/blog-kit/prompts";
import type { ChatSite } from "@sahan-sac/chat-kit/types";

import { blogSite } from "@/lib/ai/blog-site";
import { chatSite, publishedOwner } from "@/lib/chatbot/site";
import { getPageContent } from "@/lib/cms/loaders";
import { log } from "@/lib/log";
import { siteUrl } from "@/lib/site-url";
import type { AiContextScope } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

// The owner's AI context (Settings > AI context) for one feature: the global
// text, then the feature's own. Read through the cached setting, so a request
// costs no database read once warm. A failed read means no guidance, never a
// failed AI request.

export async function aiGuidance(scope: Exclude<AiContextScope, "global">): Promise<string> {
  try {
    const context = await getSetting("ai.context");
    return mergeGuidance(context.global, context[scope]);
  } catch (error) {
    log.warn("ai context unavailable", { scope, error: String(error) });
    return "";
  }
}

/** The blog site profile with the blog (or SEO) guidance attached. */
export async function blogSiteWithGuidance(scope: "blog" | "seo" = "blog"): Promise<BlogSiteProfile> {
  return { ...blogSite, guidance: await aiGuidance(scope) };
}

/**
 * The one piece of site content a chat request reads outside the Knowledge: who
 * the owner is, already public on every page. It is read here because
 * lib/chatbot may not import the CMS (lib/chatbot/isolation.test.ts). A failed
 * read means the code defaults, never a failed answer.
 */
async function owner(): Promise<ChatSite> {
  try {
    return publishedOwner(await getPageContent("site"));
  } catch (error) {
    log.warn("site identity unavailable, using defaults", { error: String(error) });
    return chatSite;
  }
}

/** The chatbot's owner identity with the chatbot guidance attached. */
export async function chatSiteWithGuidance(): Promise<ChatSite> {
  return { ...(await owner()), siteUrl: await siteUrl(), guidance: await aiGuidance("chatbot") };
}

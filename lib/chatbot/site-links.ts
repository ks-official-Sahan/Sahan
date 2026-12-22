import "server-only";

import { chatSiteWithGuidance } from "@/lib/ai/context";
import { siteUrl } from "@/lib/site-url";

/** Who the chatbot speaks for and where its replies may link: the same for a visitor and for the Playground. */
export async function chatSiteAndLinks() {
  return { site: await chatSiteWithGuidance(), siteHostname: new URL(await siteUrl()).hostname, extraHosts: ["wa.me", "t.me"] };
}

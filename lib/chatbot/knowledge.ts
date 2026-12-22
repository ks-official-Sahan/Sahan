import "server-only";

import { profileSection } from "@sahan-sac/chat-kit/knowledge";
import { partsText } from "@sahan-sac/chat-kit/parts";

import { loadOrNull } from "@/lib/cache/fallback";
import type { KnowledgeReader } from "@/lib/data/knowledge";
import { knowledgeReader } from "@/lib/data/knowledge-reader";
import { log } from "@/lib/log";

import { chatSite } from "./site";

// The reference text of a chat request. It reads the Knowledge table and nothing
// else of the site's content (isolation.test.ts); lib/chatbot/knowledge/sync.ts
// fills that table. Not cached: one small query, and an item unpublished a moment
// ago is already gone (a dropped cache tag would still serve the old text once).

const MAX_PARTS = 500;
/** About 8,000 tokens for everything, so a small free model still accepts the request. */
const MAX_LENGTH = 32_000;
const MAX_PART_LENGTH = 600;

const NOT_FILLED = "\n### Where to look\nWorks: /works\nExperience, services and skills: /about\nPosts: /updates\nContact: /contact\n\n";

export async function knowledgeText(reader: Pick<KnowledgeReader, "all">): Promise<string> {
  const parts = await reader.all(MAX_PARTS);
  // No owner part: the first rebuild after a deploy has not finished. The owner's
  // details come from the code then, never from originals that may be unpublished.
  const start = parts.some((part) => part.kind === "owner") ? "" : profileSection(chatSite) + NOT_FILLED;
  return start + partsText(parts, { maxLength: MAX_LENGTH - start.length, maxPartLength: MAX_PART_LENGTH });
}

/** The Knowledge as prompt text, or null when no database is configured. */
export async function getKnowledge(): Promise<string | null> {
  return loadOrNull(() => knowledgeText(knowledgeReader), {
    onError: (error) => log.warn("chatbot knowledge read failed during build", { error: String(error) }),
  });
}

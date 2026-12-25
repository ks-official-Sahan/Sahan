import "server-only";

import { profileSection } from "@sahan-sac/chat-kit/knowledge";
import { partsText } from "@sahan-sac/chat-kit/parts";
import type { ChatTurn } from "@sahan-sac/chat-kit/types";

import { loadOrNull } from "@/lib/cache/fallback";
import { log } from "@/lib/log";

import { findParts, type FoundParts } from "./find-parts";
import { chatSite } from "./site";

// The reference text of a chat request. It reads the Knowledge table and nothing
// else of the site's content (isolation.test.ts); lib/chatbot/knowledge/sync.ts
// fills that table. Not cached: a few small queries, and an item unpublished a moment
// ago is already gone (a dropped cache tag would still serve the old text once).

/** Sent every time, so that a question the search finds nothing for still gets a page to look at. */
const WHERE_TO_LOOK = "\n### Where to look\nWorks: /works\nExperience, services and skills: /about\nPosts: /updates\nContact: /contact\n\n";

export interface ChatKnowledge extends FoundParts {
  /** The parts as prompt text. */
  text: string;
}

export function knowledgeText(found: FoundParts): ChatKnowledge {
  // No owner part: the first rebuild after a deploy has not finished. The owner's
  // details come from the code then, never from originals that may be unpublished,
  // and a missing match says nothing about the question.
  const filled = found.parts.some((part) => part.kind === "owner");
  const text = (filled ? "" : profileSection(chatSite)) + WHERE_TO_LOOK + partsText(found.parts, { maxLength: Infinity });
  return { ...found, matched: filled ? found.matched : null, text };
}

/** The Knowledge for one question, or null when no database is configured. `turns`: the conversation before it, oldest first. */
export async function getKnowledge(question: string, turns: readonly ChatTurn[]): Promise<ChatKnowledge | null> {
  return loadOrNull(async () => knowledgeText(await findParts(question, turns)), {
    onError: (error) => log.warn("chatbot knowledge read failed during build", { error: String(error) }),
  });
}

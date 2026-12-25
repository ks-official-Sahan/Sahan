import "server-only";

import { TAGS } from "@/lib/cache/tags";
import { kept } from "@/lib/neon/kept";
import { databaseResting } from "@/lib/neon/rest";

import type { KnowledgeMatch, KnowledgePartRow, KnowledgeReader, KnowledgeVectors } from "./knowledge";
import { isDbUnavailable, repos } from "./prisma";
import { searchParts } from "./knowledge-search";

// The chatbot's only way to content (lib/chatbot/isolation.test.ts). It copies
// the read methods, so nothing else of the repositories can be reached.
// While the database rests or does not answer, both reads use one saved copy of
// every usable part, searched in memory.
export const knowledgeReader: KnowledgeReader = {
  core: () => fromCopy(() => repos.knowledge.core(), (parts) => parts.filter((part) => part.core)),
  search: (text, limit) => fromCopy<KnowledgeMatch[]>(() => repos.knowledge.search(text, limit), (parts) => searchParts(parts, text, limit)),
  all: (limit) => repos.knowledge.all(limit),
};

/** Far more than the site has; the copy must stay small enough to read for each question. */
const COPY_LIMIT = 3_000;
export const KNOWLEDGE_COPY = ["knowledge"];
export const loadKnowledgeCopy = () => knowledgeReader.all(COPY_LIMIT);

async function fromCopy<T>(read: () => Promise<T>, pick: (parts: KnowledgePartRow[]) => T): Promise<T> {
  if (!(await databaseResting("chat"))) {
    try {
      return await read();
    } catch (error) {
      if (!isDbUnavailable(error)) throw error;
    }
  }
  return pick(await kept("chat", KNOWLEDGE_COPY, [TAGS.chatbotKnowledge], loadKnowledgeCopy));
}

/** For lib/chatbot/voyage/search.ts. */
export const knowledgeVectors: KnowledgeVectors = {
  embeddedCount: (model) => repos.knowledge.embeddedCount(model),
  nearest: (model, vector, limit) => repos.knowledge.nearest(model, vector, limit),
};

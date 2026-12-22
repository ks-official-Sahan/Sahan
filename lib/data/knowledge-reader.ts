import "server-only";

import type { KnowledgeReader } from "./knowledge";
import { repos } from "./prisma";

// The chatbot's only way to content (lib/chatbot/isolation.test.ts). It copies
// the three read methods, so nothing else of the repositories can be reached.
export const knowledgeReader: KnowledgeReader = {
  core: () => repos.knowledge.core(),
  search: (text, limit) => repos.knowledge.search(text, limit),
  all: (limit) => repos.knowledge.all(limit),
};
